import session from 'express-session';

// express-session이 요구하는 저장소 인터페이스를 SQLite(sessions 표)로 구현한다.
// 인증 로직은 없고, 세션 데이터를 저장·조회·삭제만 한다.
// 서버를 다시 시작해도 로그인이 유지된다.
const DAY = 24 * 60 * 60 * 1000;

export function createSqliteStore(db) {
  const sel = db.prepare('SELECT sess, expires FROM sessions WHERE sid = ?');
  const upsert = db.prepare('INSERT OR REPLACE INTO sessions (sid, sess, expires) VALUES (?, ?, ?)');
  const del = db.prepare('DELETE FROM sessions WHERE sid = ?');
  const purge = db.prepare('DELETE FROM sessions WHERE expires <= ?');

  const expiryOf = (sess) =>
    sess?.cookie?.expires ? new Date(sess.cookie.expires).getTime() : Date.now() + DAY;

  class SqliteStore extends session.Store {
    get(sid, cb) {
      try {
        const row = sel.get(sid);
        if (!row) return cb(null, null);
        if (row.expires <= Date.now()) {
          del.run(sid);
          return cb(null, null);
        }
        cb(null, JSON.parse(row.sess));
      } catch (e) {
        cb(e);
      }
    }
    set(sid, sess, cb) {
      try {
        upsert.run(sid, JSON.stringify(sess), expiryOf(sess));
        cb?.(null);
      } catch (e) {
        cb?.(e);
      }
    }
    touch(sid, sess, cb) {
      this.set(sid, sess, cb);
    }
    destroy(sid, cb) {
      try {
        del.run(sid);
        cb?.(null);
      } catch (e) {
        cb?.(e);
      }
    }
  }

  purge.run(Date.now());
  setInterval(() => purge.run(Date.now()), 60 * 60 * 1000).unref();
  return new SqliteStore();
}
