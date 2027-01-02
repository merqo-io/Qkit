# shellcheck shell=bash
# Sourced by the seeded hooks (not run on its own): reads fields of the JSON payload in $input with the stack's JSON runtime (node or python3).
# tc_tool_field <key>...: prints the first non-empty tool_input value among the keys. Returns 3 when the payload does not parse or is not an object or has a tool_input that is not one, and any other
# non-zero status when the runtime is missing or crashed. An empty payload is an empty object.
input=${input-}
tc_tool_field() {
  printf '%s' "$input" | node -e "let b='';process.stdin.on('data',c=>b+=c);process.stdin.on('end',()=>{try{const o=JSON.parse(b.trim()||'{}');if(!o||typeof o!=='object'||Array.isArray(o)){process.exitCode=3;return}if(o.tool_input&&typeof o.tool_input!=='object'){process.exitCode=3;return}const t=o.tool_input||{};for(const k of process.argv.slice(1))if(t[k]){process.stdout.write(String(t[k]));return}}catch(e){process.exitCode=3}})" "$@" 2>/dev/null
}
# tc_hook_meta: prints "<true|false> <agent_type>" (stop_hook_active is true only for the JSON value true); "false " when the payload does not parse or the runtime is missing.
tc_hook_meta() {
  printf '%s' "$input" | node -e "let b='';process.stdin.on('data',c=>b+=c);process.stdin.on('end',()=>{try{const d=JSON.parse(b||'{}');process.stdout.write((d.stop_hook_active===true?'true':'false')+' '+String(d.agent_type||''))}catch(e){process.stdout.write('false ')}})" 2>/dev/null
}
# tc_session_id: prints the payload's session_id reduced to letters, digits, _ and - (at most 64 characters); empty when absent or the payload does not parse.
tc_session_id() {
  printf '%s' "$input" | node -e "let b='';process.stdin.on('data',c=>b+=c);process.stdin.on('end',()=>{try{const d=JSON.parse(b||'{}');process.stdout.write(String(d.session_id||'').replace(/[^A-Za-z0-9_-]/g,'').slice(0,64))}catch(e){}})" 2>/dev/null
}
