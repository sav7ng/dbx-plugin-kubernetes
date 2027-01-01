import { describe, expect, it } from 'vitest';
import { replaceImagePattern, replaceImageTag } from './imageReplace';

describe('imageReplace utils', () => {
  it('replaces tags on bare and namespaced images', () => {
    expect(replaceImageTag('nginx', '1.27')).toBe('nginx:1.27');
    expect(replaceImageTag('nginx:1.25', '1.27')).toBe('nginx:1.27');
    expect(replaceImageTag('docker.io/library/nginx:1.25', ':1.27-alpine')).toBe('docker.io/library/nginx:1.27-alpine');
  });

  it('preserves registry ports when replacing tags', () => {
    expect(replaceImageTag('harbor.local:5000/team/api', 'v2.0.0')).toBe('harbor.local:5000/team/api:v2.0.0');
    expect(replaceImageTag('harbor.local:5000/team/api:v1.9.0', 'v2.0.0')).toBe('harbor.local:5000/team/api:v2.0.0');
  });

  it('strips digests before applying a new tag', () => {
    expect(replaceImageTag('ghcr.io/org/app@sha256:abcdef1234', 'v3.1')).toBe('ghcr.io/org/app:v3.1');
    expect(replaceImageTag('ghcr.io/org/app:v3.0@sha256:abcdef1234', 'v3.1')).toBe('ghcr.io/org/app:v3.1');
  });

  it('returns original image when inputs are empty', () => {
    expect(replaceImageTag('nginx:1.25', '   ')).toBe('nginx:1.25');
    expect(replaceImageTag('', '1.27')).toBe('');
  });

  it('performs literal pattern replacement safely', () => {
    expect(replaceImagePattern('old.reg:5000/team/api:v1', 'old.reg:5000', 'new.reg:8443')).toBe(
      'new.reg:8443/team/api:v1',
    );
    expect(replaceImagePattern('a.b.c/app:v1', '.', '-')).toBe('a-b-c/app:v1');
    expect(replaceImagePattern('repo/app:v1', '', 'ignored')).toBe('repo/app:v1');
  });
});
