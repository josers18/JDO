// Agent Memory runtime client for Customer_Context_Agent. Core token by JWT bearer (signed with the org certificate), a360 exchange
// for one customer and agent, then requests to the Beacon host the exchange returns. Never logs or returns tokens, assertions or bodies.
public with sharing class AgentMemoryClient {

    public static final String AGENT_API_NAME = 'Customer_Context_Agent';
    public static final String CERTIFICATE = 'agent_memory_jwt_signing';
    public enum Plane { INGEST, CONTEXT, READ }

    private static final String A360_GRANT = 'urn:salesforce:grant-type:external:cdp';
    private static final Pattern SAFE_ID = Pattern.compile('^[A-Za-z0-9_.:-]{1,80}$');

    // Lets tests skip the signed JWT-bearer login, which cannot run without the real certificate.
    @TestVisible private static String testCoreToken;

    public class MemoryException extends Exception {}

    public class Session {
        public String token;
        public String base;
        public String ownerId;
    }

    public static Boolean isSafeId(String value) {
        return value != null && SAFE_ID.matcher(value).matches();
    }

    public static String newConversationId() {
        return 'afd-' + EncodingUtil.convertToHex(Crypto.generateAesKey(128)).substring(0, 10);
    }

    public static String nowIso() {
        return Datetime.now().formatGmt('yyyy-MM-dd\'T\'HH:mm:ss\'Z\'');
    }

    // The same instant in the running user's time zone ("2026-12-29T21:30:08-08:00"). Entry timestamps use this so the
    // extractor's "On <date>" is the day the employee spoke, not the next UTC day, and never reads like Zulu time.
    public static String localIso() {
        return Datetime.now().format('yyyy-MM-dd\'T\'HH:mm:ssXXX');
    }

    // Exchanges a fresh core token for an a360 token scoped to this customer (xid) and the agent (aid).
    public static Session open(String ownerId) {
        if (!isSafeId(ownerId)) {
            throw new MemoryException('The customer id is missing or has characters Agent Memory does not accept.');
        }
        Map<String, String> params = new Map<String, String>{
            'grant_type' => A360_GRANT,
            'subject_token' => coreToken(),
            'subject_token_type' => 'urn:ietf:params:oauth:token-type:access_token',
            'aid' => AGENT_API_NAME,
            'xid' => ownerId
        };
        List<String> pairs = new List<String>();
        for (String key : params.keySet()) {
            pairs.add(key + '=' + EncodingUtil.urlEncode(params.get(key), 'UTF-8'));
        }
        HttpRequest req = new HttpRequest();
        req.setEndpoint(URL.getOrgDomainUrl().toExternalForm() + '/services/a360/token');
        req.setMethod('POST');
        req.setTimeout(30000);
        req.setHeader('Content-Type', 'application/x-www-form-urlencoded');
        req.setBody(String.join(pairs, '&'));
        HttpResponse res = new Http().send(req);
        if (res.getStatusCode() != 200) {
            throw new MemoryException('Agent Memory token exchange failed (HTTP ' + res.getStatusCode() + ').');
        }
        Map<String, Object> parsed = (Map<String, Object>) JSON.deserializeUntyped(res.getBody());
        String token = (String) parsed.get('access_token');
        String host = (String) parsed.get('instance_url');
        if (String.isBlank(token) || String.isBlank(host)) {
            throw new MemoryException('Agent Memory token exchange returned no token or host.');
        }
        Session s = new Session();
        s.token = token;
        s.base = (host.startsWith('http') ? host : 'https://' + host).removeEnd('/');
        s.ownerId = ownerId;
        return s;
    }

    // One Beacon request. path is under /api/v1/agentic. Callers read the status; a body is never put into an error.
    public static HttpResponse send(Session s, String method, String path, Plane lane, Map<String, Object> body) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint(s.base + '/api/v1/agentic' + path);
        req.setMethod(method);
        req.setTimeout(60000);
        req.setHeader('Authorization', 'Bearer ' + s.token);
        req.setHeader('Content-Type', 'application/json');
        if (lane == Plane.INGEST) {
            req.setHeader('dataspace', 'default');
            req.setHeader('owner_id', s.ownerId);
        } else if (lane == Plane.CONTEXT) {
            req.setHeader('ctx-dataspace-ds_name', 'default');
        } else {
            req.setHeader('x-sfdc-dataspace', 'default');
        }
        req.setHeader('agent_id', AGENT_API_NAME);
        if (body != null) {
            req.setBody(JSON.serialize(body));
        }
        return new Http().send(req);
    }

    public static Boolean ok(HttpResponse res) {
        return res.getStatusCode() >= 200 && res.getStatusCode() < 300;
    }

    private static String coreToken() {
        if (testCoreToken != null) {
            return testCoreToken;
        }
        Agent_Memory_Config__mdt cfg = Agent_Memory_Config__mdt.getInstance('Default');
        if (cfg == null || String.isBlank(cfg.Consumer_Key__c) || String.isBlank(cfg.Subject_Username__c)) {
            throw new MemoryException('Agent Memory is not configured for this org.');
        }
        try {
            Auth.JWT jwt = new Auth.JWT();
            jwt.setSub(cfg.Subject_Username__c);
            jwt.setAud('https://login.salesforce.com');
            jwt.setIss(cfg.Consumer_Key__c);
            Auth.JWS jws = new Auth.JWS(jwt, CERTIFICATE);
            return new Auth.JWTBearerTokenExchange(URL.getOrgDomainUrl().toExternalForm() + '/services/oauth2/token', jws).getAccessToken();
        } catch (Exception e) {
            throw new MemoryException('Agent Memory JWT bearer login failed.');
        }
    }
}
