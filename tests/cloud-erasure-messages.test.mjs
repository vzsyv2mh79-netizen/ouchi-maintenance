import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import * as jsx from 'react/jsx-runtime';
import ts from 'typescript';

// Render the account component with a fake Auth session and RPC. No database access.
const js = ts.transpileModule(readFileSync('components/cloud-account.tsx', 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 }
}).outputText;

function fixture({ error, confirm = true, signOutFails = false, recovery = false } = {}) {
  const state = [], calls = [], exports = {};
  let cursor, mounted = false;
  const client = {
    auth: {
      onAuthStateChange(fn) {
        fn('SIGNED_IN', { user: {id:'test',email:'demo@example.invalid'} });
        return {data:{subscription:{unsubscribe(){}}}};
      },
      async signOut({ scope }) {
        calls.push(scope);
        if (signOutFails) throw new Error('lost response');
        return {error:null};
      }
    },
    async rpc(name) { calls.push(name); return {error}; }
  };
  const modules = {
    'react/jsx-runtime': jsx, './account-information.module.css': { default: {} },
    './closure-saved-read-controls':{ ClosureSavedReadControls:()=>null },
    './enrollment-controls':{ EnrollmentControls:()=>null },
    '@/lib/supabase': { getSupabase: () => client },
    react: {
      useRef: current => ({current}),
      useState(initial) {
        const i = cursor++;
        if (!(i in state)) state[i] = initial;
        return [state[i], v => { state[i] = v; }];
      },
      useEffect(fn) { if (!mounted) fn(); }
    }
  };
  runInNewContext(js, { exports, process:{env:{}}, require: name => modules[name], window:{confirm:()=>confirm} });
  function render() {
    cursor = 0;
    const nodes = [];
    function visit(node) {
      if (Array.isArray(node)) node.forEach(visit);
      else if (node?.props) { nodes.push(node.props); visit(node.props.children); }
    }
    visit(exports.CloudAccount({ disabled:false, showPolicies:false, recovery }));
    mounted = true;
    return nodes;
  }
  render();
  const button = text => render().find(n => n.children === text);
  const erase = () => button('クラウド記録を永久に削除');
  const input = () => render().find(n => n.onChange);
  if(recovery)return {button,calls};
  button('このアプリのクラウド記録を削除').onClick();
  assert.ok(render().some(n => typeof n.children === 'string' && n.children.includes('一括削除はできません')));
  assert.ok(erase().disabled);
  input().onChange({target:{value:'削除'}});
  assert.equal(erase().disabled,false);
  return { erase, calls, message:()=>render().find(n=>n.role==='status')?.children, input, button };
}

test('a failed cloud load offers sign-out without offering permanent record erasure',()=>{
  const ui=fixture({recovery:true});
  assert.ok(ui.button('ログアウト'));
  assert.equal(ui.button('このアプリのクラウド記録を削除'),undefined);
  assert.deepEqual(ui.calls,[]);
});

test('cancel does not send an erasure request or preserve destructive confirmation', async()=>{
  const ui=fixture({ confirm:false });
  await ui.erase().onClick();
  assert.deepEqual(ui.calls,[]);
  assert.ok(ui.erase().disabled);
  ui.input().onChange({target:{value:'削除'}});
  ui.button('キャンセル').onClick();
  ui.button('このアプリのクラウド記録を削除').onClick();
  assert.ok(ui.erase().disabled);
});

for(const [code,message,expected] of [
  ['P0001','Family handoff required',/家族が参加中.*削除されていません/],
  ['P0001','Legacy maintenance erasure disabled; use app retirement',/一括削除は停止/],
  ['other','Family handoff required',/再読み込み/],
  ['P0001','unexpected',/再読み込み/],
  ['','lost response',/再読み込み/]
]) test('rejection or unknown outcome never signs out or retries: '+code+' '+message, async()=>{
  const ui=fixture({ error:{code,message} });
  await ui.erase().onClick();
  assert.deepEqual(ui.calls,['erase_maintenance_data']);
  assert.match(ui.message(),expected);
  assert.ok(!ui.message().includes(message));
  assert.ok(ui.erase().disabled);
});

for(const signOutFails of [true,false]) test('confirmed removal is distinct from logout, signOutFails='+signOutFails, async()=>{
  const ui=fixture({signOutFails});
  await ui.erase().onClick();
  assert.deepEqual(ui.calls,['erase_maintenance_data','local']);
  assert.match(ui.message(),signOutFails?/削除しましたがログアウトできません/ : /クラウド記録を削除しました/);
  assert.equal(ui.erase(),undefined);
});
