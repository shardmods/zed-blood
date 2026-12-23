; Only expose complete, literal names. A fragment could select the wrong test.
((test_item name: (string . (string_content) @run @test_name .))
 (#set! tag blood-test))
((fn_item name: (identifier) @run)
 (#eq? @run "main")
 (#set! tag blood-main))
