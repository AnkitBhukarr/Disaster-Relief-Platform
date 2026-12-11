import { PAGE_LIMIT_MAX } from '../constants.js';

export function pageParams(query) {
  const limit = Math.min(Math.max(Number(query.limit) || 20, 1), PAGE_LIMIT_MAX);
  const page = Math.max(Number(query.page) || 1, 1);
  return { limit, page, skip: (page - 1) * limit };
}

export function pageMeta({ page, limit }, total) {
  return { page, limit, total, pages: Math.max(Math.ceil(total / limit), 1) };
}
