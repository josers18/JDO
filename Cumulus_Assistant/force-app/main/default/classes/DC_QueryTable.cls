/**
 * Typed table behind the dcQueryTableCard widget. QueryCustomerData builds one from its rows
 * when the agent asks for a card, so the answer renders as HXL instead of a markdown table.
 * The widget lays the columns out as a grid of wrapping cells, because the HXL tile/table
 * never wraps its cells and a wide one pushes the whole chat panel wider.
 */
global with sharing class DC_QueryTable {
    @TestVisible private static final Integer MAX_COLUMNS = 8;
    @TestVisible private static final Integer MAX_ROWS = 25;
    private static final Pattern NUMERIC = Pattern.compile('^-?\\d+(\\.\\d+)?$');
    private static final String SEPARATOR = '  ·  ';

    global class Column {
        @InvocableVariable(label='Header')
        global String header;
    }

    global class Field {
        @InvocableVariable(label='Value')
        global String value;
    }

    global class Row {
        @InvocableVariable(label='Fields')
        global List<Field> fields;
    }

    global class TableCard {
        @InvocableVariable(label='Columns')
        global List<Column> columns;
        @InvocableVariable(label='Rows')
        global List<Row> rows;
        @InvocableVariable(label='Summary')
        global String summary;
    }

    /** Builds the table from query output: up to 8 columns and 25 rows. Blank cells stay so columns line up. */
    public static TableCard build(List<String> columnNames, List<List<Object>> data, Boolean truncated) {
        Integer columnCount = Math.min(columnNames.size(), MAX_COLUMNS);
        Integer rowCount = Math.min(data.size(), MAX_ROWS);

        TableCard card = new TableCard();
        card.columns = new List<Column>();
        for (Integer c = 0; c < columnCount; c++) {
            Column col = new Column();
            col.header = header(columnNames[c]);
            card.columns.add(col);
        }

        card.rows = new List<Row>();
        for (Integer r = 0; r < rowCount; r++) {
            Row row = new Row();
            row.fields = new List<Field>();
            for (Integer c = 0; c < columnCount; c++) {
                Field f = new Field();
                f.value = cell(data[r], c);
                row.fields.add(f);
            }
            card.rows.add(row);
        }

        card.summary = summary(rowCount, data.size(), truncated == true, columnCount, columnNames.size());
        return card;
    }

    /** "ssot__CreatedDate__c" → "Created Date", "csat_score__c" → "Csat Score". */
    @TestVisible
    private static String header(String name) {
        String s = name == null ? '' : name;
        if (s.startsWith('ssot__')) {
            s = s.substring(6);
        }
        if (s.endsWith('__c')) {
            s = s.left(s.length() - 3);
        }
        s = s.replaceAll('([a-z0-9])([A-Z])', '$1 $2').replace('_', ' ').normalizeSpace();
        List<String> words = new List<String>();
        for (String w : s.split(' ')) {
            if (w.length() > 0) {
                words.add(w.left(1).toUpperCase() + w.substring(1));
            }
        }
        return words.isEmpty() ? name : String.join(words, ' ');
    }

    /** Cell text; decimals lose trailing zeros ("1250.5000" → "1250.5"). */
    @TestVisible
    private static String cell(List<Object> row, Integer column) {
        if (row == null || column >= row.size() || row[column] == null) {
            return '';
        }
        String v = String.valueOf(row[column]).trim();
        if (v.contains('.') && NUMERIC.matcher(v).matches()) {
            v = v.replaceAll('0+$', '').removeEnd('.');
        }
        return v;
    }

    private static String summary(Integer shown, Integer returned, Boolean truncated, Integer columnsShown, Integer columnsReturned) {
        String text = shown < returned
            ? 'Showing ' + shown + ' of ' + returned + (truncated ? '+' : '') + ' rows'
            : returned + ' rows';
        if (columnsShown < columnsReturned) {
            text += SEPARATOR + 'first ' + columnsShown + ' of ' + columnsReturned + ' columns';
        }
        return text;
    }
}
