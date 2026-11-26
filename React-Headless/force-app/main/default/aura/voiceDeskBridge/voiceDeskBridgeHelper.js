({
    FLUSH_MS: 500,
    HEARTBEAT_MS: 5000,
    MAX_FLUSH_TRIES: 3,
    HOLD_MS: 120000,

    // The helper is shared by every instance, so runtime state lives per component, keyed by global id.
    // Callbacks capture their own state object, so one instance never touches another's timers or buffers.
    state: function (cmp) {
        var all = this.instances;
        return all ? all[cmp.getGlobalId()] : null;
    },

    live: function (cmp, s) {
        return !!s && !s.destroyed && cmp.isValid();
    },

    start: function (cmp) {
        var helper = this;
        if (!helper.instances) helper.instances = {};
        var id = cmp.getGlobalId();
        if (helper.instances[id]) helper.stop(cmp);
        var s = {
            pending: [],
            seen: {},
            flushing: false,
            flushTries: 0,
            flushTimer: null,
            retryTimer: null,
            heartbeatTimer: null,
            holdUntil: 0,
            accepted: {},
            lastWorkItemId: null,
            subscription: null,
            transcriptHandler: null,
            destroyed: false
        };
        helper.instances[id] = s;
        helper.beat(cmp, s);
        s.heartbeatTimer = window.setInterval($A.getCallback(function () { helper.beat(cmp, s); }), helper.HEARTBEAT_MS);
        helper.subscribeCommands(cmp, s);
        helper.listenTranscript(cmp, s, 0);
    },

    stop: function (cmp) {
        var helper = this;
        var s = helper.state(cmp);
        if (!s) return;
        delete helper.instances[cmp.getGlobalId()];
        s.destroyed = true;
        window.clearInterval(s.heartbeatTimer);
        window.clearTimeout(s.flushTimer);
        window.clearTimeout(s.retryTimer);
        s.heartbeatTimer = s.flushTimer = s.retryTimer = null;
        s.holdUntil = 0;
        try {
            if (s.subscription) cmp.find('empApi').unsubscribe(s.subscription, function () {});
            if (s.transcriptHandler) cmp.find('voiceToolkitApi').removeConversationEventListener('TRANSCRIPT', s.transcriptHandler);
        } catch (e) { /* component is going away */ }
        s.subscription = s.transcriptHandler = null;
    },

    setError: function (cmp, s, text) {
        if (!this.live(cmp, s)) return;
        cmp.set('v.lastError', 'Last error: ' + text);
    },

    errText: function (err) {
        if (!err) return 'unknown';
        if (err.message) return err.message;
        if (typeof err === 'string') return err;
        return JSON.stringify(err).substring(0, 160);
    },

    beat: function (cmp, s) {
        var helper = this;
        if (!helper.live(cmp, s)) return;
        var action = cmp.get('c.heartbeat');
        action.setCallback(helper, function (res) {
            if (res.getState() !== 'SUCCESS') helper.setError(cmp, s, 'heartbeat ' + helper.errText(res.getError()[0]));
        });
        $A.enqueueAction(action);
    },

    sameId: function (a, b) {
        return !!a && !!b && String(a).substring(0, 15) === String(b).substring(0, 15);
    },

    subscribeCommands: function (cmp, s) {
        var helper = this;
        var emp = cmp.find('empApi');
        emp.onError($A.getCallback(function (err) { helper.setError(cmp, s, 'empApi ' + helper.errText(err)); }));
        emp.subscribe('/event/Voice_Desk_Command__e', -1, $A.getCallback(function (msg) {
            if (!helper.live(cmp, s)) return;
            var p = msg.data.payload;
            if (!helper.sameId(p.User_Id__c, $A.get('$SObjectType.CurrentUser.Id'))) return;
            cmp.set('v.lastCommand', 'Last command: ' + p.Action__c + ' ' + (p.Work_Id__c || '(no work id)'));
            if (p.Action__c === 'accept') helper.accept(cmp, s, p.Work_Id__c);
        })).then($A.getCallback(function (sub) {
            if (!helper.live(cmp, s)) {
                emp.unsubscribe(sub, function () {});
                return;
            }
            s.subscription = sub;
            cmp.set('v.commandStatus', 'Commands: listening');
        })).catch($A.getCallback(function (err) {
            helper.setError(cmp, s, 'subscribe ' + helper.errText(err));
        }));
    },

    listenTranscript: function (cmp, s, tries) {
        var helper = this;
        s.retryTimer = null;
        if (!helper.live(cmp, s)) return;
        try {
            var handler = $A.getCallback(function (evt) {
                if (!helper.live(cmp, s)) return;
                helper.onTranscript(cmp, s, evt && evt.detail ? evt.detail : evt);
            });
            cmp.find('voiceToolkitApi').addConversationEventListener('TRANSCRIPT', handler);
            s.transcriptHandler = handler;
            cmp.set('v.transcriptStatus', 'TRANSCRIPT: listening');
        } catch (e) {
            if (tries < 10) {
                s.retryTimer = window.setTimeout($A.getCallback(function () {
                    helper.listenTranscript(cmp, s, tries + 1);
                }), 1000);
            } else {
                cmp.set('v.transcriptStatus', 'TRANSCRIPT: not listening');
                helper.setError(cmp, s, 'TRANSCRIPT listener ' + helper.errText(e));
            }
        }
    },

    isRecordId: function (id) {
        return typeof id === 'string' && /^[a-zA-Z0-9]{15}([a-zA-Z0-9]{3})?$/.test(id);
    },

    onTranscript: function (cmp, s, d) {
        var helper = this;
        if (!d || !d.id || !d.content || !d.content.text) return;
        var voiceCallId = helper.isRecordId(d.callId) ? d.callId : s.lastWorkItemId;
        if (!voiceCallId) {
            helper.setError(cmp, s, 'transcript line skipped, no call id');
            return;
        }
        if (s.seen[d.id]) return;
        s.seen[d.id] = true;
        s.pending.push({
            eventId: d.id,
            voiceCallId: voiceCallId,
            role: d.sender ? d.sender.role : null,
            text: d.content.text,
            at: d.serverReceivedTimestamp || d.clientSentTimestamp || Date.now()
        });
        cmp.set('v.lastLine', 'Last line: ' + (d.sender ? d.sender.role : '?') + ': ' + d.content.text.substring(0, 60));
        helper.scheduleFlush(cmp, s);
    },

    scheduleFlush: function (cmp, s) {
        var helper = this;
        if (s.flushTimer || s.destroyed) return;
        s.flushTimer = window.setTimeout($A.getCallback(function () {
            s.flushTimer = null;
            helper.flush(cmp, s);
        }), helper.FLUSH_MS);
    },

    flush: function (cmp, s) {
        var helper = this;
        if (!helper.live(cmp, s) || s.flushing || !s.pending.length) return;
        // Dedupe by eventId so the server never sees a repeated id in one batch.
        var byId = {};
        var batch = [];
        s.pending.forEach(function (l) {
            if (!byId[l.eventId]) { byId[l.eventId] = true; batch.push(l); }
        });
        s.flushing = true;
        var action = cmp.get('c.saveLines');
        action.setParams({ linesJson: JSON.stringify(batch) });
        action.setCallback(helper, function (res) {
            s.flushing = false;
            if (!helper.live(cmp, s)) return;
            if (res.getState() === 'SUCCESS') {
                s.flushTries = 0;
                s.pending = s.pending.filter(function (l) { return !byId[l.eventId]; });
            } else {
                // Any failure, including DUPLICATE_VALUE from a racing upsert, is retried with the lines kept.
                s.flushTries++;
                helper.setError(cmp, s, 'saveLines ' + helper.errText(res.getError()[0]) + ' (try ' + s.flushTries + ')');
                if (s.flushTries >= helper.MAX_FLUSH_TRIES) {
                    s.pending = s.pending.filter(function (l) { return !byId[l.eventId]; });
                    s.flushTries = 0;
                }
            }
            if (s.pending.length) helper.scheduleFlush(cmp, s);
        });
        $A.enqueueAction(action);
    },

    onWorkAssigned: function (cmp, workId, workItemId) {
        var helper = this;
        var s = helper.state(cmp);
        if (!helper.live(cmp, s)) return;
        if (workItemId) s.lastWorkItemId = workItemId;
        if (s.holdUntil && Date.now() < s.holdUntil) {
            s.holdUntil = 0;
            helper.accept(cmp, s, workId);
        }
    },

    accept: function (cmp, s, workId) {
        var helper = this;
        var omni = cmp.find('omniToolkit');
        omni.getAgentWorks().then($A.getCallback(function (result) {
            if (!helper.live(cmp, s)) return null;
            var works = JSON.parse(result.works || '[]');
            var match = works.filter(function (w) { return helper.sameId(w.workId, workId); })[0]
                || works.filter(function (w) { return !w.isEngaged; })[0];
            if (!match) {
                s.holdUntil = Date.now() + helper.HOLD_MS;
                cmp.set('v.lastCommand', 'Last command: waiting for the next offer');
                return null;
            }
            var key = String(match.workId).substring(0, 15);
            if (s.accepted[key]) return null;
            s.accepted[key] = true;
            return omni.acceptAgentWork({ workId: match.workId }).then($A.getCallback(function (ok) {
                if (!helper.live(cmp, s)) return;
                cmp.set('v.lastCommand', 'Last command: accepted ' + match.workId + ' (' + ok + ')');
            }), $A.getCallback(function (err) {
                delete s.accepted[key];
                throw err;
            }));
        })).catch($A.getCallback(function (err) {
            helper.setError(cmp, s, 'accept ' + helper.errText(err));
        }));
    }
})
