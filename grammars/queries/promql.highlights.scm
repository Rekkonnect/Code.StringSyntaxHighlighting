; PromQL highlight query, authored for this target from the grammar's node
; names (MichaHoffmann/tree-sitter-promql). The upstream grammar ships no
; query.
;
; Limit: `and`, `or`, `unless`, `atan2`, `by`, `without`, `on`, `ignoring`,
; `group_left`, `group_right` and `bool` are regex-defined tokens in this
; grammar, so they produce no child node and no query can capture them. They
; stay plain. This query is deliberately small: comments, metric and function
; names, label names and values, strings, numbers, duration units, the
; string-literal operators, `offset`, and `start()`/`end()`.
(comment) @comment
(metric_name) @metric_name
(function_name) @function_name
(label_name) @label_name
(label_value) @label_value
(string_literal) @string_literal
(float_literal) @float_literal

["ms" "s" "m" "h" "d" "w" "y"] @number
["+" "-" "*" "/" "%" "^" "==" "!=" ">" "<" ">=" "<=" "=" "=~" "!~" "@"] @operator
"offset" @keyword
["start()" "end()"] @function

; Unmapped, so the punctuation stays plain. This is the fallback the target's
; mapping intentionally does not cover.
["(" ")" "[" "]" "{" "}"] @punctuation.bracket
