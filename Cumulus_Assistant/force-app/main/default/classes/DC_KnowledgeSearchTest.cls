@IsTest
private class DC_KnowledgeSearchTest {
    private static Id recordType(String developerName) {
        return Schema.SObjectType.Knowledge__kav.getRecordTypeInfosByDeveloperName().get(developerName).getRecordTypeId();
    }

    private static Knowledge__kav article(String title, String urlName, Id typeId) {
        return new Knowledge__kav(Title = title, UrlName = urlName, Language = 'en_US', RecordTypeId = typeId);
    }

    private static List<Id> insertArticles(List<Knowledge__kav> articles, List<Boolean> publish) {
        insert articles;
        Map<Id, Knowledge__kav> saved = new Map<Id, Knowledge__kav>([SELECT Id, KnowledgeArticleId FROM Knowledge__kav WHERE Id IN :articles]);
        List<Id> ids = new List<Id>();
        for (Integer i = 0; i < articles.size(); i++) {
            if (publish[i]) {
                KbManagement.PublishingService.publishArticle(saved.get(articles[i].Id).KnowledgeArticleId, true);
            }
            ids.add(articles[i].Id);
        }
        return ids;
    }

    private static Map<String, Object> search(String query, Integer maxResults) {
        DC_KnowledgeSearch.Request req = new DC_KnowledgeSearch.Request();
        req.query = query;
        req.maxResults = maxResults;
        String json = DC_KnowledgeSearch.search(new List<DC_KnowledgeSearch.Request>{ req })[0].result;
        return (Map<String, Object>) System.JSON.deserializeUntyped(json);
    }

    private static Map<String, Map<String, Object>> byTitle(Map<String, Object> result) {
        Map<String, Map<String, Object>> out = new Map<String, Map<String, Object>>();
        for (Object o : (List<Object>) result.get('articles')) {
            Map<String, Object> a = (Map<String, Object>) o;
            out.put((String) a.get('title'), a);
        }
        return out;
    }

    @IsTest
    static void returnsFaqAndKcsAnswersAndSkipsDrafts() {
        Knowledge__kav faq = article('SBA Loans', 'sba-loans-test', recordType('SDO_Knowledge_FAQ'));
        faq.FAQ_Question__c = 'Does Cumulus offer SBA loans?';
        faq.FAQ_Answer__c = '<p>Yes, SBA 7(a) up to $5 million.</p>';
        Knowledge__kav kcs = article('Dispute a Charge', 'dispute-charge-test', recordType('SDO_Knowledge_KCSArticle'));
        kcs.KCSArticle_Issue__c = 'How do I dispute a charge?';
        kcs.KCSArticle_Resolution__c = 'Call within 60 days.';
        Knowledge__kav draft = article('Draft Loans', 'draft-loans-test', recordType('SDO_Knowledge_FAQ'));
        draft.FAQ_Answer__c = 'Not published.';
        List<Id> ids = insertArticles(new List<Knowledge__kav>{ faq, kcs, draft }, new List<Boolean>{ true, true, false });
        Test.setFixedSearchResults(ids);

        Map<String, Object> result = search('loan charge', 5);

        Assert.areEqual('OK', result.get('status'), String.valueOf(result));
        Map<String, Map<String, Object>> found = byTitle(result);
        Assert.isFalse(found.containsKey('Draft Loans'), 'Draft articles are excluded');
        Map<String, Object> sba = found.get('SBA Loans');
        Assert.areEqual('FAQ', sba.get('type'));
        Assert.areEqual('Does Cumulus offer SBA loans?', sba.get('question'));
        Assert.areEqual('Yes, SBA 7(a) up to $5 million.', sba.get('answer'), 'HTML is stripped');
        Assert.isTrue(((String) sba.get('url')).startsWith('/lightning/r/Knowledge__kav/'));
        Map<String, Object> dispute = found.get('Dispute a Charge');
        Assert.areEqual('KCSArticle', dispute.get('type'));
        Assert.areEqual('How do I dispute a charge?', dispute.get('question'));
        Assert.areEqual('Issue: How do I dispute a charge?\nResolution: Call within 60 days.', dispute.get('answer'));
    }

    @IsTest
    static void retriesWithOrWhenNothingMatches() {
        Test.setFixedSearchResults(new List<Id>());
        Map<String, Object> result = search('commercial loan apply', null);
        Assert.areEqual('OK', result.get('status'));
        Assert.areEqual('No knowledge article matches this question.', result.get('message'));
        Assert.areEqual(new List<String>{ 'commercial loan apply', 'commercial OR loan OR apply' }, DC_KnowledgeSearch.testSearchedTerms);
    }

    @IsTest
    static void queryIsReducedToWords() {
        Assert.areEqual(new List<String>{ 'it', 'card' }, DC_KnowledgeSearch.words('it\'s a {card}* AND or'));
    }

    @IsTest
    static void blankQueryIsRejected() {
        Map<String, Object> result = search('  ?! ', null);
        Assert.areEqual('ERROR', result.get('status'));
        Assert.isTrue(DC_KnowledgeSearch.testSearchedTerms.isEmpty(), 'A blank query must not run a search');
    }

    @IsTest
    static void resultCountIsCapped() {
        List<Knowledge__kav> articles = new List<Knowledge__kav>();
        List<Boolean> publish = new List<Boolean>();
        for (Integer i = 0; i < 7; i++) {
            Knowledge__kav a = article('Card ' + i, 'card-test-' + i, recordType('SDO_Knowledge_FAQ'));
            a.FAQ_Answer__c = 'Card answer ' + i;
            articles.add(a);
            publish.add(true);
        }
        Test.setFixedSearchResults(insertArticles(articles, publish));
        Assert.areEqual(5, ((List<Object>) search('card', 50).get('articles')).size());
    }
}
