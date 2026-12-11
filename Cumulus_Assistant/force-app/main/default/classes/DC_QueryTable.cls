/**
 * Typed table behind the dcQueryTableCard widget. QueryCustomerData builds one from its rows
 * when the agent asks for a card, so the answer renders as HXL instead of a markdown table.
 * The widget lays the columns out as a grid of wrapping cells, because the HXL tile/table
 * never wraps its cells and a wide one pushes the whole chat panel wider.
 */
global with sharing class DC_QueryTable {
    @TestVisible private static final Integer MAX_COLUMNS = 8;
    @TestVisible private static final Integer MAX_ROWS = 25;
    // Doubles in the source come back with noise far past any real money or quantity precision.
    @TestVisible private static final Integer MAX_DECIMALS = 6;
    private static final Pattern NUMERIC = Pattern.compile('^-?\\d+(\\.\\d+)?$');
    private static final String SEPARATOR = '  ·  ';
    // Numbers that are identifiers, not quantities, keep their digits as they are.
    private static final Pattern IDENTIFIER = Pattern.compile('(?i).*\\b(id|phone|year|zip|code|ssn|number)\\b.*');
    private static final Pattern LEADING_ZERO = Pattern.compile('^-?0\\d.*');
    // A column with any decimals shows at least two places, so money lines up.
    @TestVisible private static final Integer MIN_DECIMAL_PLACES = 2;
    // Columns whose longest value (or header word) fits get a fixed width token so the text column keeps
    // the rest of the row. Fixed tokens, unlike "auto", line up between the header row and every body row.
    @TestVisible private static final Integer XS_CHARS = 6;
    @TestVisible private static final Integer SM_CHARS = 10;
    // Measured in the 398px Agentforce panel on 2026-12-10: xs is about 57px, sm about 79px, the gap between
    // cells 8px, and a row's usable width about 252px. A text column needs about 80px or it breaks mid-word.
    @TestVisible private static final Integer XS_PX = 57;
    @TestVisible private static final Integer SM_PX = 79;
    private static final Integer GAP_PX = 8;
    private static final Integer ROW_PX = 252;
    private static final Integer TEXT_MIN_PX = 80;

    global class Column {
        @InvocableVariable(label='Header')
        global String header;
        @InvocableVariable(label='Width')
        global String width;
        @InvocableVariable(label='Align')
        global String align;
    }

    global class Field {
        @InvocableVariable(label='Value')
        global String value;
        @InvocableVariable(label='Width')
        global String width;
        @InvocableVariable(label='Align')
        global String align;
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
        List<List<String>> cells = new List<List<String>>();
        for (Integer r = 0; r < rowCount; r++) {
            List<String> line = new List<String>();
            for (Integer c = 0; c < columnCount; c++) {
                line.add(cell(data[r], c));
            }
            cells.add(line);
        }

        card.columns = new List<Column>();
        for (Integer c = 0; c < columnCount; c++) {
            Column col = new Column();
            col.header = header(columnNames[c]);
            Boolean quantity = isQuantity(col.header, cells, c);
            if (quantity) {
                formatQuantities(cells, c);
            }
            col.align = quantity ? 'end' : 'start';
            col.width = width(col.header, cells, c);
            card.columns.add(col);
        }

        fit(card.columns);

        card.rows = new List<Row>();
        for (Integer r = 0; r < rowCount; r++) {
            Row row = new Row();
            row.fields = new List<Field>();
            for (Integer c = 0; c < columnCount; c++) {
                Field f = new Field();
                f.value = cells[r][c];
                f.width = card.columns[c].width;
                f.align = card.columns[c].align;
                row.fields.add(f);
            }
            card.rows.add(row);
        }

        card.summary = summary(rowCount, data.size(), truncated == true, columnCount, columnNames.size());
        return card;
    }

    /** Width token for a column: short values (dates, numbers, sides) stay narrow, anything longer shares the rest. */
    @TestVisible
    private static String width(String header, List<List<String>> cells, Integer column) {
        Integer longest = 0;
        for (String word : header.split(' ')) {
            longest = Math.max(longest, word.length());
        }
        for (List<String> line : cells) {
            longest = Math.max(longest, line[column].length());
        }
        return longest <= XS_CHARS ? 'xs' : (longest <= SM_CHARS ? 'sm' : 'stretch');
    }

    /** True when the column holds quantities: every filled cell is a plain number and the header is not an identifier. */
    @TestVisible
    private static Boolean isQuantity(String header, List<List<String>> cells, Integer column) {
        if (IDENTIFIER.matcher(header).matches()) {
            return false;
        }
        Boolean filled = false;
        for (List<String> line : cells) {
            String v = line[column];
            if (v == '') {
                continue;
            }
            if (!NUMERIC.matcher(v).matches() || LEADING_ZERO.matcher(v).matches()) {
                return false;
            }
            filled = true;
        }
        return filled;
    }

    /** Thousands separators, and the same number of decimal places down the column. */
    private static void formatQuantities(List<List<String>> cells, Integer column) {
        Integer places = 0;
        for (List<String> line : cells) {
            if (line[column].contains('.')) {
                places = Math.max(places, line[column].substringAfter('.').length());
            }
        }
        if (places > 0) {
            places = Math.max(places, MIN_DECIMAL_PLACES);
        }
        for (List<String> line : cells) {
            if (line[column] != '') {
                line.set(column, formatNumber(line[column], places));
            }
        }
    }

    /** "161952098.2" with 2 places → "161,952,098.20". */
    @TestVisible
    private static String formatNumber(String plain, Integer places) {
        Boolean negative = plain.startsWith('-');
        String digits = negative ? plain.substring(1) : plain;
        String whole = digits.substringBefore('.');
        String fraction = digits.contains('.') ? digits.substringAfter('.') : '';
        String grouped = '';
        while (whole.length() > 3) {
            grouped = ',' + whole.right(3) + grouped;
            whole = whole.left(whole.length() - 3);
        }
        grouped = whole + grouped;
        if (places > 0) {
            grouped += '.' + fraction.rightPad(places, '0');
        }
        return (negative ? '-' : '') + grouped;
    }

    /**
     * Keeps the narrow tokens only when a text column still gets its minimum width. Otherwise every column
     * shares the row equally: fixed tokens that crowd the text column out are worse than equal cells.
     */
    @TestVisible
    private static void fit(List<Column> columns) {
        Integer fixed = 0;
        Integer flexible = 0;
        for (Column col : columns) {
            if (col.width == 'xs') {
                fixed += XS_PX;
            } else if (col.width == 'sm') {
                fixed += SM_PX;
            } else {
                flexible++;
            }
        }
        Integer free = ROW_PX - GAP_PX * (columns.size() - 1) - fixed;
        if (flexible == 0 || free < TEXT_MIN_PX * flexible) {
            for (Column col : columns) {
                col.width = 'stretch';
            }
        }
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

    /**
     * Cell text; decimals lose trailing zeros ("1250.5000" → "1250.5") and float noise past
     * six decimal places is rounded off ("21357.590000000145519" → "21357.59").
     */
    @TestVisible
    private static String cell(List<Object> row, Integer column) {
        if (row == null || column >= row.size() || row[column] == null) {
            return '';
        }
        String v = String.valueOf(row[column]).trim();
        if (v.contains('.') && NUMERIC.matcher(v).matches()) {
            if (v.substringAfter('.').length() > MAX_DECIMALS) {
                v = Decimal.valueOf(v).setScale(MAX_DECIMALS, RoundingMode.HALF_UP).toPlainString();
            }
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
