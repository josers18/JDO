/**
 * Invocable behind the SearchKnowledgeArticles action of the GeneralFAQ and Product_Questions subagents.
 * Runs one SOSL search over online, English FAQ and KCS Knowledge articles as the running user and
 * returns the best matches as one JSON string. FAQ answers come from FAQ_Answer__c; KCS articles keep
 * their content in Issue, Cause and Resolution. Problems come back as status ERROR with a message.
 */
public with sharing class DC_KnowledgeSearch {
    private static final Integer DEFAULT_RESULTS = 3;
    private static final Integer MAX_RESULTS = 5;
    private static final Integer MAX_QUERY_LENGTH = 200;
    private static final Integer MAX_ANSWER_LENGTH = 4000;
    private static final String FAQ = 'FAQ';
    private static final String KCS = 'KCSArticle';
    // Record type developer names of the FAQ and KCS article types in this org.
    private static final String FAQ_TYPE = 'SDO_Knowledge_FAQ';
    private static final String KCS_TYPE = 'SDO_Knowledge_KCSArticle';

    public class Request {
        @InvocableVariable(label='Query' description='A few key words from the banker\'s question, such as dispute credit card charge' required=true)
        public String query;

        @InvocableVariable(label='Max Results' description='How many articles to return, 1 to 5. Defaults to 3.')
        public Integer maxResults;
    }

    public class Response {
        @InvocableVariable(label='Search Result' description='JSON with status, message and articles, each with articleNumber, title, type, question, answer and url')
        public String result;
    }

    public class Article {
        public String articleNumber;
        public String title;
        public String type;
        public String question;
        public String answer;
        public String url;
    }

    public class Result {
        public String status;
        public String message;
        public List<Article> articles = new List<Article>();
    }

    private class SearchException extends Exception {}

    @TestVisible private static List<String> testSearchedTerms = new List<String>();

    @InvocableMethod(label='Search Knowledge Articles' description='Searches the bank\'s published Knowledge articles (FAQs and procedures) and returns the best matching articles with their answers')
    public static List<Response> search(List<Request> requests) {
        List<Response> responses = new List<Response>();
        for (Request req : requests) {
            Response res = new Response();
            res.result = JSON.serialize(run(req));
            responses.add(res);
        }
        return responses;
    }

    private static Result run(Request req) {
        Result r = new Result();
        try {
            List<String> words = words(req == null ? null : req.query);
            Integer n = req.maxResults == null || req.maxResults < 1 ? DEFAULT_RESULTS : Math.min(req.maxResults, MAX_RESULTS);
            List<Knowledge__kav> found = find(String.join(words, ' '), n);
            if (found.isEmpty() && words.size() > 1) {
                found = find(String.join(words, ' OR '), n);
            }
            for (Knowledge__kav a : found) {
                r.articles.add(toArticle(a));
            }
            r.status = 'OK';
            if (r.articles.isEmpty()) {
                r.message = 'No knowledge article matches this question.';
            }
        } catch (SearchException e) {
            r.status = 'ERROR';
            r.message = e.getMessage();
        } catch (Exception e) {
            System.debug(LoggingLevel.ERROR, 'DC_KnowledgeSearch: ' + e.getTypeName() + ': ' + e.getMessage());
            r.status = 'ERROR';
            r.message = 'The knowledge search failed.';
        }
        return r;
    }

    /** The query as plain words; SOSL operators and reserved characters are dropped. */
    @TestVisible
    private static List<String> words(String query) {
        String text = query == null ? '' : query.left(MAX_QUERY_LENGTH).replaceAll('[^\\p{L}\\p{N}]+', ' ');
        List<String> found = new List<String>();
        for (String w : text.normalizeSpace().split(' ')) {
            if (w.length() > 1 && !new Set<String>{ 'and', 'or', 'not' }.contains(w.toLowerCase())) {
                found.add(w);
            }
        }
        if (found.isEmpty()) {
            throw new SearchException('Say what to search for.');
        }
        return found;
    }

    private static List<Knowledge__kav> find(String terms, Integer n) {
        testSearchedTerms.add(terms);
        Map<String, Schema.RecordTypeInfo> types = Schema.SObjectType.Knowledge__kav.getRecordTypeInfosByDeveloperName();
        Set<Id> typeIds = new Set<Id>();
        for (String name : new List<String>{ FAQ_TYPE, KCS_TYPE }) {
            if (types.containsKey(name)) {
                typeIds.add(types.get(name).getRecordTypeId());
            }
        }
        if (typeIds.isEmpty()) {
            throw new SearchException('The FAQ and KCS article types are not set up in this org.');
        }
        List<List<SObject>> results = [
            FIND :terms IN ALL FIELDS
            RETURNING Knowledge__kav(
                Id, ArticleNumber, Title, RecordTypeId, FAQ_Question__c, FAQ_Answer__c,
                KCSArticle_Issue__c, KCSArticle_Cause__c, KCSArticle_Resolution__c
                WHERE PublishStatus = 'Online' AND Language = 'en_US' AND RecordTypeId IN :typeIds
                LIMIT :n)
            WITH USER_MODE
        ];
        return (List<Knowledge__kav>) results[0];
    }

    private static Article toArticle(Knowledge__kav a) {
        Article out = new Article();
        out.articleNumber = a.ArticleNumber;
        out.title = a.Title;
        out.url = '/lightning/r/Knowledge__kav/' + a.Id + '/view';
        Id kcsType = Schema.SObjectType.Knowledge__kav.getRecordTypeInfosByDeveloperName().get(KCS_TYPE)?.getRecordTypeId();
        if (a.RecordTypeId == kcsType) {
            out.type = KCS;
            out.question = plain(a.KCSArticle_Issue__c);
            List<String> parts = new List<String>();
            addPart(parts, 'Issue', a.KCSArticle_Issue__c);
            addPart(parts, 'Cause', a.KCSArticle_Cause__c);
            addPart(parts, 'Resolution', a.KCSArticle_Resolution__c);
            out.answer = String.join(parts, '\n');
        } else {
            out.type = FAQ;
            out.question = plain(a.FAQ_Question__c);
            out.answer = plain(a.FAQ_Answer__c);
        }
        out.answer = out.answer == null ? null : out.answer.left(MAX_ANSWER_LENGTH);
        return out;
    }

    private static void addPart(List<String> parts, String label, String value) {
        String text = plain(value);
        if (String.isNotBlank(text)) {
            parts.add(label + ': ' + text);
        }
    }

    private static String plain(String value) {
        return String.isBlank(value) ? null : value.stripHtmlTags().trim();
    }
}