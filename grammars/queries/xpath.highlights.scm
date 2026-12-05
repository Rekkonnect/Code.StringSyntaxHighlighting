; XPath highlight query, authored from the vendored grammar's node names.
;
; Grammar limits, reproduced with the vendored xpath.wasm and not fixed here:
; - An element name that is also an axis keyword does not parse. /root/child
;   and /a/child end in an ERROR node because `child` is the axis name, while
;   /root/a and //book/title parse cleanly.
; - A predicate with spaces around `=` fails (`//a[ @id = "1" ]` ends in an
;   ERROR node), while `//a[@id="1"]` parses.
; - `=` is not a token in this grammar, so it cannot be captured and stays
;   plain. The other comparison operators (`!=`, `<`, `>`, `<=`, `>=`, `<<`,
;   `>>`), the keyword operators (`and`, `or`, `div`, `mod`) and the union `|`
;   are hidden the same way, so XPath's comparison, boolean and union operators
;   produce no nodes here.
; - Multi-line input is a single expression.
;
; Categories: node tests (element names, axis names, kind tests, `*`),
; attribute names, operators, punctuation, strings, numbers and functions.

; Node tests: element names, axis names, kind tests and the wildcard.
(step_expr (name_test (identifier) @xpath.node_test))
(name_test (wildcard) @xpath.node_test)
; Axis names are anonymous tokens; scoping them to `step_expr` keeps them out of
; ERROR nodes, where the same word is an unparsable element name.
(step_expr
  ["child" "descendant" "descendant-or-self" "parent" "self" "following"
   "following-sibling" "preceding" "preceding-sibling" "ancestor"
   "ancestor-or-self" "attribute" "namespace"] @xpath.node_test)
[(text_test) (any_kind_test) (comment_test) (pi_test)] @xpath.node_test

; Attribute names: the name_test immediately after `@`.
(step_expr (abbrev_foward) . (name_test (identifier) @xpath.key.attribute))

; Operators.
(abbrev_foward) @xpath.operator.at
["//" "/"] @xpath.operator.path
["::"] @xpath.operator.axis

; Punctuation.
["[" "]"] @xpath.punctuation.bracket

; Literals.
(string_literal) @xpath.string
[(integer_literal) (decimal_literal)] @xpath.number

; Function names.
(function_call (identifier) @xpath.function)
