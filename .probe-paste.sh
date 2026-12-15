#!/bin/bash
# Paste one command into the terminal dock's xterm textarea.
# usage: bash /tmp/paste.sh "dir .probe-term.js"
node -e 'process.stdout.write("(function(){const t=document.querySelector(\".xterm-helper-textarea\");if(!t)return \"no terminal\";const d=new DataTransfer();d.setData(\"text/plain\","+JSON.stringify(process.argv[1])+");t.focus();t.dispatchEvent(new ClipboardEvent(\"paste\",{clipboardData:d,bubbles:true,cancelable:true}));return \"pasted\"})()")' "$1" > /tmp/eval.js
agent-browser --session task-agentos-ui eval "$(cat /tmp/eval.js)"
