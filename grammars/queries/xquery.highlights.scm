; XQuery highlight query, authored from the vendored grammar's node names.
;
; Grammar limits, reproduced with the vendored xquery.wasm and not fixed here:
; - `module namespace ...` does not parse; the module_declaration becomes an
;   ERROR node. `declare namespace ...` parses.
; - the `namespace` axis does not parse (`//a/namespace::b` ends in ERROR).
; - the arrow operator `=>` does not parse.
; - a type expression alone does not parse (`element()*`, `item()?`); it parses
;   only inside a declaration (`declare variable $x as xs:string`).
; - a comment alone is not a program; it parses only next to or inside an
;   expression, and nested comments do not parse.
;
; Categories: comments, strings, numbers, variable names, function names,
; type names, element and tag names, keyword tokens and operators. Punctuation
; stays plain.

; Comments.
(comment) @comment

; Strings: the literal text, escapes and string-constructor characters.
[(char_data) (string_constructor_chars)] @string
[(escape_quote) (escape_apos) (escape_enclosed) (char_ref) (predefined_entity_ref)] @string.special

; Numbers.
[(integer_literal) (decimal_literal) (double_literal)] @number

; Variable names.
(var_ref (identifier) @variable.name)
(variable (identifier) @variable.name)
(for_binding (identifier) @variable.name)
(let_binding (identifier) @variable.name)

; Function names.
(function_call (identifier) @function.name)
(function_declaration (identifier) @function.name)
(named_function_ref (identifier) @function.name)

; Type names.
(sequence_type) @type.name
(cast_expr (identifier) @type.name)
(castable_expr (identifier) @type.name)
(any_kind_test) @type.name

; Element and tag names.
(name_test) @element.name
(start_tag (identifier) @element.name)
(end_tag (identifier) @element.name)
(empty_tag (identifier) @element.name)

; Direct attribute names, and the braces of an enclosed expression.
(direct_attribute (identifier) @attribute.name)
(enclosed_expr "{" @punctuation)
(enclosed_expr "}" @punctuation)

; Keyword tokens.
["for" "let" "where" "order" "by" "ascending" "descending" "collation"
 "return" "if" "then" "else" "and" "or" "div" "idiv" "mod" "eq" "ne"
 "lt" "le" "gt" "ge" "is" "to" "union" "intersect" "except" "some"
 "every" "satisfies" "typeswitch" "case" "default" "as" "in" "of"
 "instance" "cast" "castable" "treat" "declare" "variable" "function"
 "external" "namespace" "import" "module" "version" "encoding" "xquery"
 "boundary-space" "preserve" "strip" "construction" "base-uri" "ordering"
 "ordered" "unordered" "empty" "greatest" "least" "copy-namespaces"
 "no-preserve" "inherit" "no-inherit" "decimal-format" "schema" "switch"
 "try" "catch" "count" "at" "allowing" "group" "stable" "map" "array"
 "child" "descendant" "descendant-or-self" "parent" "self" "following"
 "following-sibling" "preceding" "preceding-sibling" "ancestor"
 "ancestor-or-self" "attribute" "element" "text" "comment"
 "processing-instruction" "document-node" "window" "tumbling" "sliding"
 "start" "end" "previous" "next" "when" "context"] @keyword

; Operators.
["+" "-" "/" "//" "|" "||" "=" ":=" "!" "?"] @operator
