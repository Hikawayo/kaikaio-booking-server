import jwt from 'jsonwebtoken';
import { JwtPayload } from '../types';

// 固定验签算法，禁止调用方降级为 HS256/none 等算法
export const ACCESS_TOKEN_ALGORITHM = 'RS256';

export interface VerifyAccessTokenOptions {
  issuer?: jwt.VerifyOptions['issuer'];
  audience?: jwt.VerifyOptions['audience'];
}

// 从 Authorization 头提取 token：兼容裸 token 与 `Bearer <token>` 两种写法
export function normalizeAccessToken(header?: string | null): string {
  if (!header) return '';
  const trimmed = header.trim();
  if (!trimmed || trimmed === 'null') return '';
  return trimmed.replace(/^Bearer(?:\s+|$)/i, '').trim();
}

// 统一 access token 验签入口：固定 RS256；配置了 issuer / audience 时强制校验对应声明
export function verifyAccessToken(
  token: string,
  publicKey: string,
  options: VerifyAccessTokenOptions = {}
): JwtPayload {
  const verifyOptions: jwt.VerifyOptions = {
    algorithms: [ ACCESS_TOKEN_ALGORITHM ],
  };

  if (options.issuer) {
    verifyOptions.issuer = options.issuer;
  }
  if (options.audience) {
    verifyOptions.audience = options.audience;
  }

  return jwt.verify(token, publicKey, verifyOptions) as JwtPayload;
}

// 刷新令牌验签：与 access token 使用相同算法/选项，仅接受 type=refresh，失败返回 null
export function verifyRefreshToken(
  token: string,
  publicKey: string,
  options: VerifyAccessTokenOptions = {}
): JwtPayload | null {
  if (!token) return null;
  try {
    const payload = verifyAccessToken(token, publicKey, options);
    if ((payload as any).type !== 'refresh') return null;
    return payload;
  } catch {
    return null;
  }
}
