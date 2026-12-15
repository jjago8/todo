// Supabase 연결·보안 점검: npm run check-supabase --prefix server
// 로그인 없이(anon 키로) 읽기만 한다. 계정을 만들거나 데이터를 쓰지 않는다. 키는 출력하지 않는다.
import 'dotenv/config';
import { anonClient, SUPABASE_URL, SUPABASE_KEY } from './supabase.js';

const ok = (m) => console.log(`  [OK]   ${m}`);
const warn = (m) => console.log(`  [주의] ${m}`);
const bad = (m) => {
  console.log(`  [실패] ${m}`);
  process.exitCode = 1;
};

console.log(`프로젝트: ${new URL(SUPABASE_URL).hostname}`);
console.log(`키 종류 : ${SUPABASE_KEY.startsWith('sb_publishable_') ? 'publishable 키' : 'anon(JWT) 키'} (secret/service_role 키는 서버가 시작을 거부함)`);

// 1) Auth 서버 설정
console.log('\n[1] 인증(Auth) 설정');
try {
  const res = await fetch(`${SUPABASE_URL}/auth/v1/settings`, { headers: { apikey: SUPABASE_KEY } });
  if (res.status === 401 || res.status === 403) {
    bad('API 키가 거부되었습니다. SUPABASE_ANON_KEY가 이 프로젝트의 키인지 확인하세요.');
  } else if (!res.ok) {
    bad(`Auth 서버 응답 오류(${res.status}). SUPABASE_URL을 확인하세요.`);
  } else {
    const s = await res.json();
    ok('Auth 서버에 연결됨');
    if (s.disable_signup) warn('가입이 꺼져 있습니다(Auth 설정). 가입을 쓰려면 켜세요.');
    if (s.mailer_autoconfirm) {
      ok('이메일 확인 없이 바로 가입·로그인됩니다(Confirm email 꺼짐).');
    } else {
      warn('Confirm email이 켜져 있어, 가입 후 메일의 링크를 눌러야 로그인됩니다. 개발 중 바로 쓰려면 Authentication → Providers → Email에서 끌 수 있습니다.');
    }
  }
} catch (e) {
  bad(`연결하지 못했습니다: ${e.message}. SUPABASE_URL과 인터넷 연결을 확인하세요.`);
}

// 2) 표/RLS: 로그인하지 않은 상태에서 막혀 있어야 한다
console.log('\n[2] 로그인하지 않은 접근이 막혀 있는지(RLS/권한)');
const sb = anonClient();
for (const table of ['todos', 'assignees']) {
  const { data, error } = await sb.from(table).select('id').limit(1);
  if (error?.code === 'PGRST205' || error?.code === '42P01') {
    bad(`${table} 표가 없습니다. supabase/schema.sql을 SQL Editor에서 실행하세요.`);
  } else if (error?.code === '42501' || error?.status === 401 || error?.status === 403) {
    ok(`${table}: 로그인 없이는 접근 거부됨`);
  } else if (error) {
    bad(`${table}: 예상 밖 오류 ${error.code ?? ''} ${error.message}`);
  } else if (data.length === 0) {
    warn(`${table}: 오류는 없지만 0행입니다(RLS가 막는 것으로 보임). schema.sql의 REVOKE가 적용됐는지 확인하세요.`);
  } else {
    bad(`${table}: 로그인 없이 데이터가 읽혔습니다! RLS를 즉시 확인하세요.`);
  }
}

const rpc = await sb.rpc('reorder_todos', { ids: [] });
if (rpc.error?.code === 'PGRST202') bad('reorder_todos 함수가 없습니다. supabase/schema.sql을 실행하세요.');
else if (rpc.error?.code === '42501') ok('reorder_todos: 로그인 없이는 호출 거부됨');
else if (rpc.error) bad(`reorder_todos: 예상 밖 오류 ${rpc.error.code ?? ''} ${rpc.error.message}`);
else warn('reorder_todos가 로그인 없이 호출됐습니다. schema.sql의 REVOKE를 확인하세요(RLS 때문에 데이터는 바뀌지 않음).');

console.log(process.exitCode ? '\n문제가 있습니다. 위 [실패] 항목을 먼저 해결하세요.' : '\n점검 완료.');
