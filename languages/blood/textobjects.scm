[(fn_item) (test_item)] @function.around
[(fn_item body: (block "{" (_)* @function.inside "}"))
 (test_item body: (block "{" (_)* @function.inside "}"))]

[(struct_item) (enum_item) (trait_item) (service_item)
 (impl_item) (layer_item) (bundle_item)] @class.around
(struct_item (field) @class.inside)
(enum_item (variant) @class.inside)
[(trait_item (fn_item) @class.inside)
 (impl_item (fn_item) @class.inside)]
(service_item (_) @class.inside)
((doc_comment)+ @comment.around)
((line_comment)+ @comment.around)
