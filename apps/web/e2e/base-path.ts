function normalizeBasePath(value: string): string {
  if (value === '' || value === '/') {
    return '';
  }
  const prefixed = value.startsWith('/') ? value : `/${value}`;
  return prefixed.replace(/\/+$/, '');
}

export const basePath = normalizeBasePath(
  process.env.PUBLIC_BASE_PATH ?? '/mynextrace',
);

export function appPath(path = '/'): string {
  const normalized = path.startsWith('/') ? path : `/${path}`;
  return `${basePath}${normalized}`;
}
