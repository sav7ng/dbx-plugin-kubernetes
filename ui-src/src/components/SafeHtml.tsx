import React, { useCallback, useMemo } from 'react';
import { Empty, message } from 'antd';
import { openExternalUrl } from '../bridge/dbx';
import { useWorkbench } from '../context/WorkbenchContext';
import { resolveExternalHref, sanitizeHtml } from '../utils/sanitizeHtml';

export const SafeHtml: React.FC<{ html?: string; emptyText?: string }> = ({ html, emptyText = '-' }) => {
  const { status, locale } = useWorkbench();
  const baseUrl = status?.serverUrl;
  const clean = useMemo(() => sanitizeHtml(html || '', { baseUrl }), [html, baseUrl]);

  const handleClick = useCallback((e: React.MouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement | null;
    const anchor = target?.closest('a[href]') as HTMLAnchorElement | null;
    if (!anchor) return;
    e.preventDefault();
    e.stopPropagation();
    const safeUrl = resolveExternalHref(anchor.getAttribute('href') || '', baseUrl);
    if (!safeUrl) {
      message.warning(locale === 'en' ? 'Blocked unsafe link' : '已拦截不安全的链接');
      return;
    }
    void openExternalUrl(safeUrl).then((res) => {
      if (res === 'copied') message.info(locale === 'en' ? 'Link copied' : '链接已复制');
    });
  }, [baseUrl, locale]);

  if (!clean.trim()) return <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={emptyText} />;
  return <div className="k8s-safe-html" onClick={handleClick} dangerouslySetInnerHTML={{ __html: clean }} />;
};
