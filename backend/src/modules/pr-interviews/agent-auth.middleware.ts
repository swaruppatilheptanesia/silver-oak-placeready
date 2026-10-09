import { NextFunction, Request, Response } from 'express';
import { env } from '../../config/env';
import { AuthenticationError } from '../../shared/errors';

/**
 * Server-to-server auth for the LiveKit agent worker (/api/pr/agent/*). The worker presents the
 * shared secret in `x-pr-agent-key`; these routes are mounted ABOVE the blanket JWT `authenticate`
 * so no user token is involved. With no secret configured the routes are dead (fail closed).
 */
export function requireAgentKey(req: Request, _res: Response, next: NextFunction): void {
  const key = req.headers['x-pr-agent-key'];
  if (!env.prAgentSharedSecret || key !== env.prAgentSharedSecret) {
    next(new AuthenticationError('Invalid agent key', 'PR_AGENT_KEY_INVALID'));
    return;
  }
  next();
}
