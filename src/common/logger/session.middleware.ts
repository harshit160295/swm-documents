import { v4 as uuidv4 } from 'uuid';

export function sessionIdMiddleware(req, res, next) {
  req['requestId'] = req.headers['x-request-id'] || uuidv4();

  req['clientIp'] =
    (req.headers['x-forwarded-for'] as string)?.split(',')[0] ||
    req.socket.remoteAddress ||
    'unknown';

  res.setHeader('x-request-id', req['requestId']);
  next();
}
