/**
 * reqsop-selftest admin liveticket 生成工具（零第三方依赖）
 *
 * 对应 vzan-live-service LoginBapiServiceImpl#setLoginCookie：
 *   liveticket = VzanSecurity.aesEncrypt(accountId + "/" + System.currentTimeMillis(), securityLiveTicket)
 *   VzanSecurity.aesEncrypt = AES/ECB/PKCS5Padding + Base64（key = securityLiveTicket 的 UTF-8 字节）
 * 页面/接口使用：
 *   Cookie liveticket = 生成值；Cookie UserCookieNew = 原始 accountId
 *   get_token Header buid / Body accountId = 生成值
 *
 * 配置推荐：selftest.auth.admin.accountId=原始 accountId（UUID，与 UserCookieNew 同值）、
 *          selftest.auth.admin.securityLiveTicket=dev 密钥。
 * 兼容旧配置：仅配置 accountId（静态 liveticket 快照，userlive 有效期 48h）时原样使用。
 */
import crypto from 'node:crypto';

export function aesEncrypt(plainText, key) {
  if (!plainText || !key) throw new Error('aesEncrypt 需要明文与密钥');
  const keyBuf = Buffer.from(String(key), 'utf8');
  const algo = keyBuf.length === 32 ? 'aes-256-ecb'
    : keyBuf.length === 24 ? 'aes-192-ecb'
      : keyBuf.length === 16 ? 'aes-128-ecb' : '';
  if (!algo) throw new Error(`securityLiveTicket 长度需为 16/24/32 字节（当前 ${keyBuf.length}）`);
  const cipher = crypto.createCipheriv(algo, keyBuf, null);
  cipher.setAutoPadding(true);
  return Buffer.concat([cipher.update(String(plainText), 'utf8'), cipher.final()]).toString('base64');
}

/**
 * 根据 selftest.auth.admin 配置生成当前可用的 liveticket / Cookie 值。
 * @param {object} adminCfg selftest.auth.admin
 * @param {number} [now] 毫秒时间戳
 * @returns {{ dynamic: boolean, accountId: string, liveticket: string, userCookieNew: string }}
 */
export function buildAdminTicket(adminCfg, now = Date.now()) {
  const cfg = adminCfg && typeof adminCfg === 'object' ? adminCfg : {};
  const configured = String(cfg.accountId || '').trim();
  const key = String(cfg.securityLiveTicket || '').trim();
  const hasPlaceholder = (v) => !v || /^<.*>$/.test(v);
  if (key && !hasPlaceholder(key) && !hasPlaceholder(configured)) {
    // 推荐模式：accountId 为原始 accountId（UUID），每次动态生成新 liveticket
    const liveticket = aesEncrypt(configured + '/' + now, key);
    const raw = String(cfg.userCookieNew || configured).trim() || configured;
    return { dynamic: true, accountId: configured, liveticket, userCookieNew: raw };
  }
  if (hasPlaceholder(configured)) {
    return { dynamic: false, accountId: String(cfg.userCookieNew || '').trim(), liveticket: '', userCookieNew: String(cfg.userCookieNew || '').trim() };
  }
  // 兼容旧模式：accountId 即 liveticket 快照
  return {
    dynamic: false,
    accountId: String(cfg.userCookieNew || '').trim(),
    liveticket: configured,
    userCookieNew: String(cfg.userCookieNew || '').trim(),
  };
}
