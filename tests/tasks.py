"""Run generated tasks against a recording executable in an isolated shell."""
import json
import os
from pathlib import Path
import subprocess
import tempfile

tasks = json.loads((Path(__file__).resolve().parents[1] / 'languages/blood/tasks.json').read_text())
with tempfile.TemporaryDirectory() as home:
    binary = Path(home) / 'custom blood'
    binary.write_text('#!/bin/sh\nprintf "%s\\n" "$@"\n')
    binary.chmod(0o755)
    for task in tasks:
        cmd = task['command']
        env = dict(os.environ, HOME=home, BLOOD_EXECUTABLE=str(binary),
                   file='a b/my tests.blood', case_name="one 'test' ($x)")
        result = subprocess.run(['sh','-c',cmd],env=env,input='0.0.19\n',
                                capture_output=True,text=True,check=True)
        if 'blood-test' in task.get('tags', []):
            assert result.stdout.splitlines()==['test','./'+env['file'],'-k',env['case_name'],'--exact']
        if 'read -r' in cmd:
            assert result.stdout.endswith('0.0.19\n')
            assert subprocess.run(['sh','-c',cmd],env=env,input='abc\n',text=True,
                                  capture_output=True).returncode != 0
print(len(tasks), 'task commands passed')
