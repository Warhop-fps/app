/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: QA 도우미 서버(정적 서버 tools/qa/server.mjs, 가짜 Supabase tools/qa/fake-supabase.mjs)를 127.0.0.1의 빈 포트에 연다.
 *          일부 Windows PC에서 listen이 가끔 EFAULT(bad address in system call argument)로 실패한다. 코드와 상관없는 일이라
 *          잠깐 쉬고 같은 서버로 다시 연다(Node는 listen이 실패한 서버에 listen을 다시 부르는 것을 허용한다). 다른 오류는 그대로 던진다.
 */

/**
 * @param {import('node:net').Server} server 아직 열지 않은 서버(http.createServer 등)
 * @param {{ host?: string, port?: number, tries?: number, waitMs?: number }} [opt]
 * @returns {Promise<import('node:net').Server>} 연 서버(server.address()로 포트를 읽는다)
 */
export async function listenLocal(server, { host = '127.0.0.1', port = 0, tries = 10, waitMs = 60 } = {}) {
  for (let attempt = 1; ; attempt++) {
    try {
      await new Promise((resolve, reject) => {
        const onError = (err) => { server.off('listening', onListening); reject(err); };
        const onListening = () => { server.off('error', onError); resolve(); };
        server.once('error', onError);
        server.once('listening', onListening);
        try { server.listen(port, host); } catch (err) { server.off('error', onError); server.off('listening', onListening); reject(err); }
      });
      return server;
    } catch (err) {
      if (!err || err.code !== 'EFAULT' || attempt >= tries) throw err;
      await new Promise((r) => setTimeout(r, waitMs));
    }
  }
}
