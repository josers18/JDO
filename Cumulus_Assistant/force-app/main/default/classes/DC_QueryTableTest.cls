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
    static void roundsFloatNoiseButKeepsRealDecimals() {
        // The trades Total that showed 21357.590000000145519 in the panel.
        Assert.areEqual('21357.59', DC_QueryTable.cell(new List<Object>{ '21357.590000000145519' }, 0));
        Assert.areEqual('186553.28', DC_QueryTable.cell(new List<Object>{ '186553.27999999883584' }, 0));
        Assert.areEqual('0.3', DC_QueryTable.cell(new List<Object>{ '0.30000000000000004' }, 0));
        Assert.areEqual('-5.25', DC_QueryTable.cell(new List<Object>{ '-5.2500000000000009' }, 0));
        Assert.areEqual('100', DC_QueryTable.cell(new List<Object>{ '100.0000000000001' }, 0), 'Noise that rounds to a whole number drops the point');
        Assert.areEqual('12.3456', DC_QueryTable.cell(new List<Object>{ '12.3456' }, 0), 'Short decimals are untouched');
        Assert.areEqual('0.000123', DC_QueryTable.cell(new List<Object>{ '0.000123' }, 0), 'Small real decimals within six places are untouched');
        Assert.areEqual('v1.2.3000000000000', DC_QueryTable.cell(new List<Object>{ 'v1.2.3000000000000' }, 0), 'Non-numeric text is untouched');

        DC_QueryTable.TableCard card = DC_QueryTable.build(
            new List<String>{ 'total' },
            new List<List<Object>>{ new List<Object>{ Decimal.valueOf('21357.590000000145519') }, new List<Object>{ 251 } },
            false);
        Assert.areEqual('21357.59', card.rows[0].fields[0].value);
        Assert.areEqual('251', card.rows[1].fields[0].value);
    }

    @IsTest
    static void shortColumnsGetNarrowWidthsWhenTheTextColumnStillFits() {
        DC_QueryTable.TableCard card = DC_QueryTable.build(
            new List<String>{ 'day', 'name', 'side' },
            new List<List<Object>>{
                new List<Object>{ '2026-12-01', 'Northpointe Bancshares, Inc.', 'BUY' },
                new List<Object>{ '2026-11-20', 'Montreal Bancorp', 'SELL' }
            },
            false);

        Assert.areEqual('sm', card.columns[0].width, 'A 10 character date is small');
        Assert.areEqual('stretch', card.columns[1].width, 'Text longer than a date takes the rest');
        Assert.areEqual('xs', card.columns[2].width);
        for (DC_QueryTable.Row row : card.rows) {
            for (Integer c = 0; c < card.columns.size(); c++) {
                Assert.areEqual(card.columns[c].width, row.fields[c].width, 'Cells repeat their column width so rows line up');
            }
        }
    }

    @IsTest
    static void everyColumnSharesTheRowWhenNarrowTokensWouldCrowdOutText() {
        DC_QueryTable.TableCard card = DC_QueryTable.build(
            new List<String>{ 'day', 'name', 'side', 'qty', 'total' },
            new List<List<Object>>{ new List<Object>{ '2026-12-01', 'Northpointe Bancshares, Inc.', 'BUY', 1000, '30967.2' } },
            false);

        for (Integer c = 0; c < card.columns.size(); c++) {
            Assert.areEqual('stretch', card.columns[c].width);
            Assert.areEqual('stretch', card.rows[0].fields[c].width);
        }
    }

    @IsTest
    static void allShortColumnsShareTheRow() {
        DC_QueryTable.TableCard card = DC_QueryTable.build(
            new List<String>{ 'side', 'qty' },
            new List<List<Object>>{ new List<Object>{ 'BUY', 10 } },
            false);

        Assert.areEqual('stretch', card.columns[0].width);
        Assert.areEqual('stretch', card.columns[1].width);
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
