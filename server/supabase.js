import { createClient } from '@supabase/supabase-js';

const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_ANON_KEY;

if (!url || !key) {
  console.error('SUPABASE_URL 또는 SUPABASE_ANON_KEY가 없습니다. server/.env를 확인하세요. (server/.env.example 참고)');
  process.exit(1);
}

// RLS를 우회하는 키(service_role / secret)는 이 서버에서 절대 쓰지 않는다. 실수로 넣었으면 시작을 거부한다.
function isPrivilegedKey(k) {
  if (k.startsWith('sb_secret_')) return true;
  const parts = k.split('.');
  if (parts.length === 3) {
    try {
      const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
      return payload.role === 'service_role';
    } catch {
      return false;
    }
  }
  return false;
}
if (isPrivilegedKey(key)) {
  console.error(
    'SUPABASE_ANON_KEY에 RLS를 우회하는 secret/service_role 키가 들어 있습니다. ' +
      '공개용(anon 또는 publishable) 키로 바꾸세요. 이 서버는 사용자 토큰으로만 DB에 접근합니다.'
  );
  process.exit(1);
}

export const SUPABASE_URL = url.replace(/\/+$/, '');
export const SUPABASE_KEY = key;

const base = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } };

// 사용자 토큰이 없는 클라이언트: 가입·로그인·토큰 확인·갱신에만 쓴다. 표 접근에는 쓰지 않는다.
export const anonClient = () => createClient(SUPABASE_URL, SUPABASE_KEY, base);

// 로그인한 사용자의 토큰으로 호출하는 클라이언트: 모든 DB 접근은 이것으로만 한다(RLS가 적용된다).
export const userClient = (accessToken) =>
  createClient(SUPABASE_URL, SUPABASE_KEY, {
    ...base,
    global: { headers: { Authorization: `Bearer ${accessToken}` } },
  });
