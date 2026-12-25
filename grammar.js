/**
 * @file jq grammar for tree-sitter
 * @author Alexander Flurie
 * @license BSD-3-Clause AND MIT
 */

/// <reference types="tree-sitter-cli/dsl" />
// @ts-check

/* These are based on the precedence order in gojq */
const PREC = {
  // %nonassoc tokFuncDefPost tokTermPost
  FUNCDEF_TERM: 1,
  // %right '|'
  PIPE: 2,
  // %left ','
  COMMA: 3,
  // %right tokAltOp
  TOKALTOP: 4,
  // %nonassoc tokUpdateOp
  TOKUPDATEOP: 5,
  // %left tokOrOp
  TOKOROP: 6,
  // %left tokAndOp
  TOKANDOP: 7,
  // %nonassoc tokCompareOp
  TOKCOMPAREOP: 8,
  // %left '+' '-'
  MATH_LOW: 9,
  // %left '*' '/' '%'
  MATH_HIGH: 10,
  // %nonassoc tokAs tokIndex '.' '?' tokEmptyCatch
  DOT: 11,
  // %nonassoc '[' tokTry tokCatch
  SQUARE: 12,
  // %precedence "try" "catch"
  TRY: 13,
};

// The forms of a query that may stand in an object value as well as anywhere else. `operand` is the query each of them
// takes on its left and right.
const operators = ($, operand) => [
  $._control,
  // Not a term, so that a suffix after it stays inside the `try`.
  field("unary_minus", seq("-", alias($._try, $.query))),
  field("optional", prec(PREC.SQUARE, seq(operand, "?"))),
  field("alternative", prec.right(PREC.TOKALTOP, seq(operand, "//", operand))),
  field("update", prec.right(PREC.TOKUPDATEOP, seq(operand, $._tokUpdateOp, operand))),
  field("boolean_or", prec.left(PREC.TOKOROP, seq(operand, "or", operand))),
  field("boolean_and", prec.left(PREC.TOKANDOP, seq(operand, "and", operand))),
  field("compare", prec.left(PREC.TOKCOMPAREOP, seq(operand, $._tokCompareOp, operand))),
  field("math", prec.left(PREC.MATH_LOW, seq(operand, $._tokMathLow, operand))),
  field("math", prec.left(PREC.MATH_HIGH, seq(operand, $._tokMathHigh, operand))),
];

const IDENT = /([a-zA-Z_][a-zA-Z_0-9]*::)*[a-zA-Z_][a-zA-Z_0-9]*/;

module.exports = grammar({
  name: "jq",
  word: ($) => $._IDENT,
  extras: ($) => [$.comment, /\s/],
  conflicts: ($) => [[$._control, $._optional_control]],
  rules: {
    program: ($) => seq(optional($.moduleheader), optional($.programbody)),

    moduleheader: ($) => seq("module", $.constobject, ";"),

    // A library is imports and definitions with no query after them.
    programbody: ($) => choice(seq(repeat1($.import_), optional($._main)), $._main),
    _main: ($) => choice($._library, $.query),
    // Right recursion: what follows the last definition decides between a library and a query.
    _library: ($) => seq($.funcdef, optional($._library)),

    import_: ($) =>
      choice(
        seq("import", $.string, "as", $._tokIdentVariable, optional($.constobject), ";"),
        seq("include", $.string, optional($.constobject), ";"),
      ),

    funcdef: ($) => seq("def", $.identifier, optional($.funcdefargs), ":", $.query, ";"),

    funcdefargs: ($) => seq("(", $._tokIdentVariable, repeat(seq(";", $._tokIdentVariable)), ")"),

    _tokIdentVariable: ($) => choice($.identifier, $.variable),

    query: ($) =>
      prec.right(
        choice(
          prec(PREC.FUNCDEF_TERM, seq($.funcdef, $.query)),
          field("chained_query", prec.right(PREC.PIPE, seq($.query, "|", $.query))),
          field("chained_binding", prec.right(PREC.PIPE, seq($.binding, "|", $.query))),
          field("label", prec.right(PREC.PIPE, seq("label", $.variable, "|", $.query))),
          field("comma_sep_query", prec.left(PREC.COMMA, seq($.query, ",", $.query))),
          ...operators($, $.query),
          field("term", prec(PREC.FUNCDEF_TERM, $._term)),
        ),
      ),

    // An object value ends at a comma and binds nothing, so it has its own queries, which show as `query` nodes.
    _value: ($) => choice($._term, alias($._value_operation, $.query)),
    _value_operand: ($) => choice(field("term", $._term), $._value_operation),
    _value_operation: ($) => prec.right(choice(...operators($, alias($._value_operand, $.query)))),

    // Terms in jq, so that `if . then 1 end as $x` works.
    _control: ($) => choice($._closed_control, $._try),

    // `try` binds tighter than every binary operator: `try .a // 1` is `(try .a) // 1`.
    _try: ($) => field("try_catch", prec.right(PREC.TRY, seq("try", $.query, optional($.catch)))),

    // The forms that end in a token of their own, so that a suffix after them can only belong to them.
    _closed_control: ($) =>
      choice(
        field(
          "reduce",
          prec(PREC.DOT, seq("reduce", $._value, "as", $._bindpatterns, "(", $.query, ";", $.query, ")")),
        ),
        field(
          "foreach_1",
          prec(PREC.DOT, seq("foreach", $._value, "as", $._bindpatterns, "(", $.query, ";", $.query, ")")),
        ),
        field(
          "foreach_2",
          prec(
            PREC.DOT,
            seq("foreach", $._value, "as", $._bindpatterns, "(", $.query, ";", $.query, ";", $.query, ")"),
          ),
        ),
        field("if_statement", seq("if", $.query, "then", $.query, repeat($.elif), optional($.else), "end")),
      ),

    binding: ($) => seq(choice($._term, alias($._control, $.query)), "as", $._bindpatterns),
    _bindpatterns: ($) => seq($._pattern, repeat(seq("?//", $._pattern))),
    _pattern: ($) => choice($.variable, seq("[", $.arraypatterns, "]"), seq("{", $.objectpatterns, "}")),
    arraypatterns: ($) => seq($._pattern, repeat(seq(",", $._pattern))),
    objectpatterns: ($) => seq($.objectpattern, repeat(seq(",", $.objectpattern))),
    objectpattern: ($) =>
      choice(seq(choice($.objectkey, $.string, seq("(", $.query, ")")), ":", $._pattern), $.variable),
    _term: ($) =>
      choice(
        ".",
        alias("..", $.recurse),
        $.index,
        field("array_access", prec(PREC.SQUARE, seq(".", $.suffix))),
        field("object_param", seq(".", $.string)),
        "null",
        "true",
        "false",
        field("function", seq($.funcname, optional(seq("(", $.args, ")")))),
        $.variable,
        $.number,
        $.format,
        $.string,
        field("query_within_parens", seq("(", $.query, ")")),
        field("unary_plus", prec.left(seq("+", $._term))),
        field("unary_minus", prec.left(seq("-", $._term))),
        field("empty_object", seq("{", "}")),
        field("object", seq("{", $.objectkeyvals, "}")),
        field("object_2", seq("{", $.objectkeyvals, ",", "}")),
        field("empty_array", seq("[", "]")),
        field("array", seq("[", $.query, "]")),
        field("break_statement", seq("break", $.variable)),
        field("term_with_object_access", seq($._term, $.index)),
        prec(PREC.SQUARE, seq($._term, $.suffix)),
        prec(PREC.SQUARE + 1, seq($._term, "?")),
        prec(PREC.SQUARE, seq($._term, ".", $.suffix)),
        seq($._term, ".", $.string),
        field("term_with_object_access", seq(alias($._closed_control, $.query), $.index)),
        prec(PREC.SQUARE, seq(alias($._closed_control, $.query), $.suffix)),
        prec(PREC.SQUARE, seq(alias($._closed_control, $.query), ".", $.suffix)),
        seq(alias($._closed_control, $.query), ".", $.string),
        field("unary_minus", prec.left(seq("-", alias($._closed_control, $.query)))),
        field("term_with_object_access", seq(alias($._optional_control, $.query), $.index)),
        prec(PREC.SQUARE, seq(alias($._optional_control, $.query), $.suffix)),
        prec(PREC.SQUARE, seq(alias($._optional_control, $.query), ".", $.suffix)),
        seq(alias($._optional_control, $.query), ".", $.string),
      ),

    // `end?` on its own is an optional query. Only with a suffix after it is it a term, which takes one token more to
    // tell, so both readings are kept until then.
    _optional_control: ($) =>
      field("optional", seq(alias(choice($._closed_control, $._optional_control), $.query), "?")),

    funcname: ($) => $._IDENT,

    suffix: ($) =>
      choice(
        seq("[", "]"),
        seq("[", $.query, "]"),
        seq("[", $.query, ":", "]"),
        seq("[", ":", $.query, "]"),
        seq("[", $.query, ":", $.query, "]"),
      ),

    args: ($) => choice($.query, seq($.args, ";", $.query)),

    elif: ($) => seq("elif", $.query, "then", $.query),

    else: ($) => seq("else", $.query),

    catch: ($) => prec.right(PREC.TRY, seq("catch", $.query)),

    objectkeyvals: ($) => choice($.objectkeyval, seq($.objectkeyvals, ",", $.objectkeyval)),

    objectkeyval: ($) =>
      choice(
        seq($.objectkey, ":", $.objectval),
        seq($.string, ":", $.objectval),
        seq("(", $.query, ")", ":", $.objectval),
        $.objectkey,
        $.string,
      ),

    objectkey: ($) => choice($.identifier, $.variable, $.keyword),

    objectval: ($) => seq($._value, repeat(seq("|", $._value))),

    constterm: ($) => choice($.constobject, $.constarray, $.number, $.string, "null", "true", "false"),

    constobject: ($) => seq("{", optional(seq($.constobjectkeyval, repeat(seq(",", $.constobjectkeyval)))), "}"),

    constobjectkeyval: ($) => seq(choice($.identifier, $.keyword, $.string), ":", $.constterm),

    constarray: ($) => seq("[", optional(seq($.constterm, repeat(seq(",", $.constterm)))), "]"),

    keyword: ($) =>
      choice(
        "module",
        "import",
        "include",
        "def",
        "as",
        "if",
        "then",
        "else",
        "elif",
        "end",
        "and",
        "or",
        "reduce",
        "foreach",
        "try",
        "catch",
        "label",
        "break",
        "__loc__",
      ),
    string: ($) => choice($._QQSTRING, seq($.format, $._QQSTRING)),
    identifier: ($) => $._IDENT,
    // `$$$$name` is how jq's own library moves a value out of a variable.
    variable: (_) => /(\$\$\$)?\$([a-zA-Z_][a-zA-Z_0-9]*::)*[a-zA-Z_][a-zA-Z_0-9]*/,
    // TODO maybe move these directly into where they are used?
    _tokMathLow: ($) => choice("+", "-"),
    _tokMathHigh: ($) => choice("*", "/", "%"),
    _tokUpdateOp: ($) => choice("|=", "+=", "-=", "*=", "/=", "//=", "%=", "="),
    _tokCompareOp: ($) => choice("==", "!=", ">=", "<=", ">", "<"),
    format: ($) => /@[a-zA-Z0-9_]+/,
    // As in jq, a field name follows its dot directly and may be a keyword: `.end` is a field, `. end` is not.
    index: ($) => seq(".", alias(token.immediate(IDENT), $.identifier)),
    number: ($) => /([0-9]+(\.[0-9]*)?|\.[0-9]+)([eE][+-]?[0-9]+)?/,
    _QQSTRING: ($) => choice(seq('"', '"'), seq('"', $._inner_string, '"')),
    _inner_string: ($) => repeat1(prec.left(choice($._string_content, $.string_interp))),
    string_interp: ($) => seq("\\\(", $.query, "\)"),
    _string_content: ($) => repeat1(choice(token.immediate(/[^\\"]+/), $._escape_sequence)),

    _escape_sequence: ($) => token.immediate(seq("\\", /(\"|\\|\/|b|f|n|r|t|u)/)),
    _IDENT: (_) => IDENT,
    // A comment goes on to the next line after an odd number of backslashes.
    comment: (_) => token(prec(-10, /#([^\\\r\n]|\\(\r?\n|.))*\\?/)),
  },
});
