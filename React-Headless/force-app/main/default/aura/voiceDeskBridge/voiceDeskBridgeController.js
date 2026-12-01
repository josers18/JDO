({
    init: function (cmp, event, helper) {
        helper.start(cmp);
    },
    destroy: function (cmp, event, helper) {
        helper.stop(cmp);
    },
    onWorkAssigned: function (cmp, event, helper) {
        helper.onWorkAssigned(cmp, event.getParam('workId'), event.getParam('workItemId'));
    }
})
