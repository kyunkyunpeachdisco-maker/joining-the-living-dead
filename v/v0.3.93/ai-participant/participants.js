// 1つのセッション（1台のパソコンか、クラウドの Claude Code の1つのセッション）で、AI の参加者を何人か動かすための道具（#126）。
// 参加者1人ごとに、参加者として遊ぶブラウザ（participant-browser.js）を1つと、AI を呼ぶつなぎ役（turn-by-other-ai.js --on-call）を1つ動かす。
// 参加者どうしは、文脈を分けたまま：AI は、毎回、その参加者の画面と、その参加者のメモだけを見せられる（道具は持たない）。
// 次の担当へ残るのは、部屋のリポジトリ（rooms/<部屋>/ai/<id>/）に書いたメモと設定だけ。
//
// 使い方（このファイルと participant-browser.js・turn-by-other-ai.js を、同じフォルダに置く）：
// 　node participants.js add <id> [--name <呼び名>] [--ai claude|gemini|codex] [--model <モデル>] [--effort <考える深さ>] [--goal <やることを書いたファイル>]
// 　　　… 参加者を1人足す（このフォルダの participants.json に書く）。id は英小文字・数字・-・_。何も付けなければ、Claude（Opus の中）
// 　node participants.js remove <id>   … 参加者を外す（動いているときは、先に stop）
// 　node participants.js list          … 参加者と、それぞれのブラウザのポートを出す
// 　node participants.js serve [--pw <playwright の場所>] [--browser msedge|chrome|chromium] [--idle <分>]
// 　　　… 全員のブラウザを開き、つなぎ役を「呼ばれたら動く」形で動かす（裏で動かしたままにする）。記録は logs/ に出る
// 　node participants.js share-token <渡す側の id> <受け取る側の id>
// 　　　… 渡す側のブラウザのキー・ターミナルの登録（トークン）を、受け取る側のブラウザへ写す。値は、どこにも出さない。
// 　　　　 受け取る側のブラウザは、先にキー・ターミナルのページへ移す（部屋に入っていたら、部屋のリンクを open し直す）
// 　node participants.js stop          … 全員のブラウザとつなぎ役を止める
// ブラウザ1つへの頼み（部屋を開く・呼び名を書く・トークンを入れる など）は、node participant-browser.js <頼み> --port <その参加者のポート>。
const fs = require('fs'), path = require('path'), http = require('http'), { spawn } = require('child_process');
const DIR = __dirname, CONF = path.join(DIR, 'participants.json'), BASE_PORT = 8791;
const argv = process.argv.slice(2);
const opt = (k, d) => { const i = argv.indexOf('--' + k); if(i < 0) return d; const v = argv[i + 1]; argv.splice(i, 2); return v; };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const load = () => { try { const o = JSON.parse(fs.readFileSync(CONF, 'utf8')); return Array.isArray(o.participants) ? o : { participants:[] }; } catch(e){ return { participants:[] }; } };
const save = o => fs.writeFileSync(CONF, JSON.stringify(o, null, 2) + '\n');
const portOf = (o, id) => BASE_PORT + o.participants.findIndex(p => p.id === id);
const ID_OK = /^[a-z0-9][a-z0-9_-]{0,39}$/;
const KT_PAGE = process.env.JTLD_KT_PAGE || 'https://kyunkyunpeachdisco-maker.github.io/key-terminal/'; // share-token で、受け取る側が開くページ（試しでは差し替える）
const ask = (port, q) => new Promise(res => {
  const r = http.request({ host:'127.0.0.1', port, path:'/', method:'POST', agent:false, headers:{ 'Content-Type':'application/json' } }, s => { let t = ''; s.setEncoding('utf8'); s.on('data', d => t += d); s.on('end', () => res(t)); });
  r.on('error', e => res('（つながらない：' + (e.code || e.message) + '）')); r.end(JSON.stringify(q));
});
const AIS = { claude:{ name:'Claude', model:'opus', effort:'medium' }, gemini:{ name:'Gemini', model:'', effort:'' }, codex:{ name:'Codex', model:'', effort:'' } };
if(process.env.JTLD_OTHER_AI_FAKE) AIS.fake = { name:'Fake', model:'', effort:'' }; // 試し用（tools/tests/vparticipants.js）

(async () => {
  const cmd = argv[0] || 'list';
  if(cmd === 'add'){
    const id = argv[1] || '', ai = opt('ai', 'claude');
    if(!ID_OK.test(id)) return console.log('id は、英小文字・数字・-・_ で40文字まで（例：gemini-1）');
    if(!AIS[ai]) return console.log('--ai は claude・gemini・codex のどれか');
    const o = load();
    if(o.participants.some(p => p.id === id)) return console.log(id + ' は、もういます。変えるときは、remove してから add し直します。');
    const goal = opt('goal', '');
    if(goal && !fs.existsSync(goal)) return console.log('やることのファイルがありません：' + goal);
    const p = { id, name:opt('name', AIS[ai].name), ai, model:opt('model', AIS[ai].model), effort:opt('effort', AIS[ai].effort), goal:goal ? path.resolve(goal) : '' };
    o.participants.push(p); save(o);
    return console.log('足した：' + p.id + '（呼び名 ' + p.name + '、' + p.ai + (p.model ? ' ' + p.model : '') + (p.effort ? ' ' + p.effort : '') + '）。ポート ' + portOf(o, id) + '。動かしているときは、serve を止めて動かし直します。');
  }
  if(cmd === 'remove'){
    const o = load(), n = o.participants.length; o.participants = o.participants.filter(p => p.id !== argv[1]);
    if(o.participants.length === n) return console.log(argv[1] + ' はいません。');
    save(o); return console.log('外した：' + argv[1] + '（ブラウザの記憶 profiles/' + argv[1] + ' は残してある。ほかの参加者のポートが変わることがある）');
  }
  if(cmd === 'list'){
    const o = load();
    if(!o.participants.length) return console.log('参加者はいません。node participants.js add <id> で足します。');
    for(const p of o.participants){ const r = await ask(portOf(o, p.id), { cmd:'look' }); console.log(p.id + '　呼び名 ' + p.name + '　' + p.ai + (p.model ? ' ' + p.model : '') + (p.effort ? ' ' + p.effort : '') + '　ポート ' + portOf(o, p.id) + '　' + (r.startsWith('（つながらない') ? '止まっている' : '動いている')); }
    return;
  }
  if(cmd === 'share-token'){
    const o = load(), [from, to] = argv.slice(1);
    if(!o.participants.some(p => p.id === from) || !o.participants.some(p => p.id === to) || from === to) return console.log('share-token <渡す側の id> <受け取る側の id>（どちらも add した参加者）');
    await ask(portOf(o, to), { cmd:'open', args:[KT_PAGE] }); // 受け取る側は、ゲームと同じ github.io のページにいないと、キー・ターミナルに入れられない
    const want = await ask(portOf(o, to), { cmd:'keys-want' });
    if(!want.startsWith('ktkeys-pub.')) return console.log(to + '：' + want.split('\n')[0]);
    const box = await ask(portOf(o, from), { cmd:'keys-give', args:[want.trim()] });
    if(!box.startsWith('ktkeys.')) return console.log(from + '：' + box.split('\n')[0]);
    const took = (await ask(portOf(o, to), { cmd:'keys-take', args:[box.trim()] })).split('\n')[0];
    return console.log(to + '：' + took + (took.startsWith('失敗') ? '' : '（このブラウザは、キー・ターミナルのページを開いている。部屋に入るときは、部屋のリンクを open する）'));
  }
  if(cmd === 'stop'){
    const o = load();
    for(const p of o.participants) console.log(p.id + '：' + (await ask(portOf(o, p.id), { cmd:'quit' })).split('\n')[0]);
    return; // つなぎ役は、ブラウザにつながらなくなると、自分で止まる
  }
  if(cmd === 'serve'){
    const o = load();
    if(!o.participants.length) return console.log('参加者はいません。node participants.js add <id> で足します。');
    const pw = opt('pw', process.env.JTLD_PW || ''), browser = opt('browser', ''), idle = opt('idle', '');
    fs.mkdirSync(path.join(DIR, 'logs'), { recursive:true });
    const kids = [];
    const run = (name, args) => { const out = fs.openSync(path.join(DIR, 'logs', name + '.log'), 'a'); const k = spawn(process.execPath, args, { cwd:DIR, stdio:['ignore', out, out], windowsHide:true }); kids.push(k); return k; };
    const stopAll = () => { for(const k of kids) try { k.kill(); } catch(e){} process.exit(0); };
    process.on('SIGINT', stopAll); process.on('SIGTERM', stopAll);
    for(const p of o.participants){
      const port = portOf(o, p.id);
      run(p.id + '-browser', [path.join(DIR, 'participant-browser.js'), 'serve', '--port', String(port), '--profile', path.join(DIR, 'profiles', p.id), ...(pw ? ['--pw', pw] : []), ...(browser ? ['--browser', browser] : [])]);
      let up = false;
      for(let i = 0; i < 90 && !up; i++){ up = !(await ask(port, { cmd:'look' })).startsWith('（つながらない'); if(!up) await sleep(1000); }
      if(!up){ console.log(p.id + '：ブラウザが動きませんでした（logs/' + p.id + '-browser.log）'); stopAll(); }
      run(p.id + '-ai', [path.join(DIR, 'turn-by-other-ai.js'), '--on-call', '--port', String(port), '--id', p.id, '--name', p.name, '--ai', p.ai, ...(p.model ? ['--model', p.model] : []), ...(p.effort ? ['--effort', p.effort] : []), ...(p.goal ? ['--goal', p.goal] : []), ...(idle ? ['--idle', idle] : [])]);
      console.log(p.id + '：動かした（呼び名 ' + p.name + '、ポート ' + port + '）');
    }
    console.log('全員を動かした。呼ばれるまで、AI は動かない。止めるときは、node participants.js stop');
    await new Promise(r => { let left = kids.length; for(const k of kids) k.on('exit', () => { if(--left === 0) r(); }); });
    return console.log('全員止まった');
  }
  console.log('分からない頼みです：' + cmd + '（add・remove・list・serve・share-token・stop）');
})();
