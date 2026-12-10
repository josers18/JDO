@IsTest
private class DC_QueryTableTest {
    @IsTest
    static void buildsColumnHeadersAndCellsInOrder() {
        DC_QueryTable.TableCard card = DC_QueryTable.build(
            new List<String>{ 'ssot__CreatedDate__c', 'csat_score__c', 'Loan_Balance__c' },
            new List<List<Object>>{
                new List<Object>{ '2026-11-12', 9, '1250.5000' },
                new List<Object>{ '2026-10-01', null, '300.00' }
            },
            false);

        Assert.areEqual(3, card.columns.size());
        Assert.areEqual('Created Date', card.columns[0].header);
        Assert.areEqual('Csat Score', card.columns[1].header);
        Assert.areEqual('Loan Balance', card.columns[2].header);
        Assert.areEqual(2, card.rows.size());
        List<DC_QueryTable.Field> first = card.rows[0].fields;
        Assert.areEqual(3, first.size());
        Assert.areEqual('2026-11-12', first[0].value);
        Assert.areEqual('9', first[1].value);
        Assert.areEqual('1250.5', first[2].value, 'Trailing zeros are trimmed');
        Assert.areEqual('300', card.rows[1].fields[2].value);
        Assert.areEqual('2 rows', card.summary);
    }

    @IsTest
    static void capsRowsAndColumnsAndSaysSo() {
        List<String> names = new List<String>();
        for (Integer c = 0; c < 10; c++) {
            names.add('col' + c + '__c');
        }
        List<List<Object>> data = new List<List<Object>>();
        for (Integer r = 0; r < 200; r++) {
            List<Object> row = new List<Object>();
            for (Integer c = 0; c < 10; c++) {
                row.add('r' + r + 'c' + c);
            }
            data.add(row);
        }

        DC_QueryTable.TableCard card = DC_QueryTable.build(names, data, true);

        Assert.areEqual(DC_QueryTable.MAX_COLUMNS, card.columns.size());
        Assert.areEqual(DC_QueryTable.MAX_ROWS, card.rows.size());
        Assert.areEqual(DC_QueryTable.MAX_COLUMNS, card.rows[0].fields.size());
        Assert.areEqual('r0c7', card.rows[0].fields[DC_QueryTable.MAX_COLUMNS - 1].value);
        Assert.areEqual('Showing 25 of 200+ rows  ·  first 8 of 10 columns', card.summary);
    }

    @IsTest
    static void headerSplitsCamelCaseAndKeepsOddNames() {
        Assert.areEqual('Page Url', DC_QueryTable.header('pageUrl__c'));
        Assert.areEqual('Account Id', DC_QueryTable.header('ssot__AccountId__c'));
        Assert.areEqual('COUNT(*)', DC_QueryTable.header('COUNT(*)'));
        Assert.areEqual('Expr0', DC_QueryTable.header('expr0'));
    }

    @IsTest
    static void blankAndMissingCellsKeepTheirColumn() {
        DC_QueryTable.TableCard card = DC_QueryTable.build(
            new List<String>{ 'a__c', 'b__c' },
            new List<List<Object>>{ new List<Object>{ 'x' }, new List<Object>{ null, 'z' } },
            false);
        Assert.areEqual(2, card.rows[0].fields.size());
        Assert.areEqual('x', card.rows[0].fields[0].value);
        Assert.areEqual('', card.rows[0].fields[1].value);
        Assert.areEqual(2, card.rows[1].fields.size());
        Assert.areEqual('', card.rows[1].fields[0].value);
        Assert.areEqual('z', card.rows[1].fields[1].value);
    }
}
