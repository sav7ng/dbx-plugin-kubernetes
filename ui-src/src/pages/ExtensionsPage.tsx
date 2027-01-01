import React, { useCallback, useEffect, useState } from 'react';
import {
  Alert,
  Descriptions,
  Drawer,
  Empty,
  Flex,
  Input,
  Space,
  Spin,
  Table,
  Tabs,
  Tag,
  Typography,
} from 'antd';
import { SearchOutlined } from '@ant-design/icons';
import { invokeRPC } from '../bridge/dbx';
import { PageHeader } from '../components/PageHeader';
import { StatusTag } from '../components/StatusTag';
import { TermTag } from '../components/TermTag';
import { YamlCodeEditor } from '../components/YamlCodeEditor';
import { useWorkbench } from '../context/WorkbenchContext';
import { SPACE } from '../theme/theme';
import type { CRDSummary, CustomResourceItem, HelmReleaseDetail, HelmReleaseSummary, HelmResourceRef, HelmRevisionItem } from '../types/k8s';
import { formatAge } from '../utils/format';
import { describeCRDScope } from '../utils/k8sTerms';
import { compareAge, compareNumber, compareText } from '../utils/tableSort';

export const ExtensionsPage: React.FC = () => {
  const { connectionId, namespace, refreshTick, locale, openYaml } = useWorkbench();
  const isEn = locale === 'en';
  const [tab, setTab] = useState<'crds' | 'helm'>('crds');
  const [keyword, setKeyword] = useState('');
  const [crds, setCrds] = useState<CRDSummary[]>([]);
  const [releases, setReleases] = useState<HelmReleaseSummary[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  // CRD instances drawer
  const [selectedCRD, setSelectedCRD] = useState<CRDSummary | null>(null);
  const [crItems, setCrItems] = useState<CustomResourceItem[]>([]);
  const [crLoading, setCrLoading] = useState(false);
  const [crError, setCrError] = useState('');

  // Helm release drawer
  const [helmDetail, setHelmDetail] = useState<HelmReleaseDetail | null>(null);
  const [helmTarget, setHelmTarget] = useState<{ namespace: string; name: string } | null>(null);
  const [helmLoading, setHelmLoading] = useState(false);
  const [helmError, setHelmError] = useState('');

  const load = useCallback(async () => {
    if (!connectionId) return;
    setLoading(true);
    setError('');
    try {
      if (tab === 'crds') {
        const res = await invokeRPC<{ items: CRDSummary[] }>('k8s/crds/list', { connectionId, keyword });
        setCrds(res.items || []);
      } else {
        const res = await invokeRPC<{ items: HelmReleaseSummary[] }>('k8s/helm/list', { connectionId, namespace, keyword });
        setReleases(res.items || []);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [connectionId, tab, namespace, keyword]);

  useEffect(() => {
    const t = window.setTimeout(() => void load(), 150);
    return () => window.clearTimeout(t);
  }, [load, refreshTick]);

  const openCRDInstances = async (crd: CRDSummary) => {
    setSelectedCRD(crd);
    setCrLoading(true);
    setCrError('');
    setCrItems([]);
    try {
      const res = await invokeRPC<{ items: CustomResourceItem[] }>('k8s/crds/resources', {
        connectionId,
        group: crd.group,
        version: crd.version,
        plural: crd.plural,
        namespace: crd.scope === 'Namespaced' ? namespace : '',
        limit: 200,
      });
      setCrItems(res.items || []);
    } catch (err) {
      setCrError(err instanceof Error ? err.message : String(err));
    } finally {
      setCrLoading(false);
    }
  };

  const openHelmRelease = async (rel: HelmReleaseSummary) => {
    setHelmTarget({ namespace: rel.namespace, name: rel.name });
    setHelmError('');
    setHelmLoading(true);
    setHelmDetail(null);
    try {
      const res = await invokeRPC<HelmReleaseDetail>('k8s/helm/get', {
        connectionId,
        namespace: rel.namespace,
        name: rel.name,
      });
      setHelmDetail(res);
    } catch (err) {
      setHelmError(err instanceof Error ? err.message : String(err));
    } finally {
      setHelmLoading(false);
    }
  };

  return (
    <Flex vertical gap={SPACE.sm}>
      <PageHeader
        title={isEn ? 'CRDs & Helm Releases' : 'CRD 与 Helm 扩展资源'}
        subtitle={
          isEn
            ? 'Read-only browser for CustomResourceDefinitions, custom resources, and Helm v3 releases (values redacted).'
            : '只读浏览 CRD、自定义资源实例及 Helm v3 发布记录（敏感 Values 自动脱敏，不暴露 Secret 清单原文）。'
        }
      />
      {error && <Alert type="error" showIcon message={error} />}

      <Tabs
        className="k8s-view-tabs"
        activeKey={tab}
        onChange={(k) => setTab(k as 'crds' | 'helm')}
        items={[
          { key: 'crds', label: isEn ? 'CRDs' : '自定义资源定义 (CRDs)' },
          { key: 'helm', label: isEn ? 'Helm Releases' : 'Helm 应用发布' },
        ]}
      />

      <div className="k8s-filter-toolbar">
        <Input
          allowClear
          prefix={<SearchOutlined />}
          placeholder={isEn ? 'Search name, group, kind, or chart...' : '搜索名称、Group、Kind 或 Chart...'}
          value={keyword}
          onChange={(e) => setKeyword(e.target.value)}
          style={{ width: 300 }}
        />
      </div>

      {tab === 'crds' ? (
        <Table<CRDSummary>
          size="middle"
          rowKey="name"
          loading={loading}
          dataSource={crds}
          scroll={{ x: 960 }}
          pagination={{ pageSize: 20 }}
          columns={[
            {
              title: 'Kind',
              dataIndex: 'kind',
              width: 190,
              ellipsis: true,
              sorter: (a, b) => compareText(a.kind, b.kind),
              render: (v: string, r) => <a className="mono-text" onClick={() => void openCRDInstances(r)}>{v}</a>,
            },
            {
              title: 'Group',
              dataIndex: 'group',
              width: 230,
              ellipsis: true,
              sorter: (a, b) => compareText(a.group, b.group),
            },
            {
              title: isEn ? 'Version' : '版本',
              dataIndex: 'version',
              width: 105,
              sorter: (a, b) => compareText(a.version, b.version),
              render: (v: string) => <Tag color="cyan">{v}</Tag>,
            },
            {
              title: isEn ? 'Scope' : '作用域',
              dataIndex: 'scope',
              width: 120,
              sorter: (a, b) => compareText(a.scope, b.scope),
              render: (v: string) => <TermTag term={describeCRDScope(v)} isEn={isEn} />,
            },
            {
              title: 'Plural',
              dataIndex: 'plural',
              width: 160,
              ellipsis: true,
              sorter: (a, b) => compareText(a.plural, b.plural),
            },
            {
              title: isEn ? 'Age' : '存活',
              dataIndex: 'creationTimestamp',
              width: 90,
              sorter: (a, b) => compareAge(a.creationTimestamp, b.creationTimestamp),
              render: formatAge,
            },
          ]}
        />
      ) : (
        <Table<HelmReleaseSummary>
          size="middle"
          rowKey={(r) => `${r.namespace}/${r.name}`}
          loading={loading}
          dataSource={releases}
          scroll={{ x: 960 }}
          pagination={{ pageSize: 20 }}
          columns={[
            {
              title: isEn ? 'Release' : '发布名',
              dataIndex: 'name',
              width: 190,
              ellipsis: true,
              sorter: (a, b) => compareText(a.name, b.name),
              render: (v: string, r) => <a className="mono-text" onClick={() => void openHelmRelease(r)}>{v}</a>,
            },
            {
              title: isEn ? 'Namespace' : '命名空间',
              dataIndex: 'namespace',
              width: 130,
              ellipsis: true,
              sorter: (a, b) => compareText(a.namespace, b.namespace),
            },
            {
              title: isEn ? 'Rev' : '版本号',
              dataIndex: 'revision',
              width: 90,
              sorter: (a, b) => compareNumber(a.revision, b.revision),
              render: (v: number, r) => `#${v} (${r.revisionCount})`,
            },
            {
              title: isEn ? 'Status' : '状态',
              dataIndex: 'status',
              width: 115,
              sorter: (a, b) => compareText(a.status, b.status),
              render: (v: string) => <StatusTag status={v} />,
            },
            {
              title: 'Chart',
              width: 190,
              ellipsis: true,
              sorter: (a, b) => compareText(`${a.chart}-${a.chartVersion}`, `${b.chart}-${b.chartVersion}`),
              render: (_, r) => <span className="mono-text">{`${r.chart}-${r.chartVersion}`}</span>,
            },
            {
              title: 'AppVersion',
              dataIndex: 'appVersion',
              width: 120,
              sorter: (a, b) => compareText(a.appVersion, b.appVersion),
            },
            {
              title: isEn ? 'Updated' : '更新时间',
              dataIndex: 'lastDeployed',
              width: 110,
              sorter: (a, b) => compareAge(a.lastDeployed, b.lastDeployed),
              render: formatAge,
            },
          ]}
        />
      )}

      {/* CRD Custom Resource Instances Drawer */}
      <Drawer
        width="min(1040px, 90vw)"
        open={Boolean(selectedCRD)}
        onClose={() => setSelectedCRD(null)}
        title={selectedCRD ? <Space><Tag color="cyan">{selectedCRD.kind}</Tag><span className="mono-text">{`${selectedCRD.group}/${selectedCRD.version}`}</span></Space> : null}
      >
        {crError && <Alert type="error" showIcon message={crError} style={{ marginBottom: 12 }} />}
        <Table<CustomResourceItem>
          size="small"
          rowKey={(r) => `${r.namespace || '_cluster'}/${r.name}`}
          loading={crLoading}
          dataSource={crItems}
          scroll={{ x: 640 }}
          pagination={{ pageSize: 20 }}
          columns={[
            {
              title: isEn ? 'Name' : '名称',
              dataIndex: 'name',
              width: 220,
              ellipsis: true,
              sorter: (a, b) => compareText(a.name, b.name),
              render: (v: string) => <span className="mono-text">{v}</span>,
            },
            {
              title: isEn ? 'Namespace' : '命名空间',
              dataIndex: 'namespace',
              width: 130,
              sorter: (a, b) => compareText(a.namespace, b.namespace),
              render: (v?: string) => v || '-',
            },
            {
              title: isEn ? 'Status' : '状态',
              dataIndex: 'statusSummary',
              width: 130,
              ellipsis: true,
              sorter: (a, b) => compareText(a.statusSummary, b.statusSummary),
              render: (v?: string) => v ? <StatusTag status={v} /> : '-',
            },
            {
              title: isEn ? 'Age' : '存活',
              dataIndex: 'creationTimestamp',
              width: 85,
              sorter: (a, b) => compareAge(a.creationTimestamp, b.creationTimestamp),
              render: formatAge,
            },
            {
              title: 'YAML',
              width: 80,
              render: (_, r) =>
                selectedCRD && (
                  <button
                    type="button"
                    className="k8s-action-btn"
                    onClick={() =>
                      openYaml({
                        kind: selectedCRD.kind,
                        namespace: r.namespace,
                        name: r.name,
                        group: selectedCRD.group,
                        version: selectedCRD.version,
                        plural: selectedCRD.plural,
                      })
                    }
                  >
                    YAML
                  </button>
                ),
            },
          ]}
        />
      </Drawer>

      {/* Helm Release Detail Drawer */}
      <Drawer
        width="min(1080px, 90vw)"
        open={helmLoading || Boolean(helmDetail) || Boolean(helmError)}
        onClose={() => { setHelmDetail(null); setHelmTarget(null); setHelmError(''); setHelmLoading(false); }}
        title={
          helmDetail ? (
            <Space><Tag color="cyan">Helm</Tag><span className="mono-text">{`${helmDetail.namespace}/${helmDetail.name}`}</span></Space>
          ) : helmTarget ? (
            <Space><Tag color="cyan">Helm</Tag><span className="mono-text">{`${helmTarget.namespace}/${helmTarget.name}`}</span></Space>
          ) : 'Helm Release'
        }
      >
        {helmError && <Alert type="error" showIcon message={helmError} style={{ marginBottom: 12 }} />}
        {helmLoading && !helmDetail ? (
          <div style={{ textAlign: 'center', padding: 48 }}><Spin /></div>
        ) : helmDetail ? (
          <Tabs
            items={[
              {
                key: 'overview',
                label: isEn ? 'Overview' : '概览与历史',
                children: (
                  <Flex vertical gap={14}>
                    <Descriptions size="small" bordered column={2}>
                      <Descriptions.Item label="Chart">{`${helmDetail.chart}-${helmDetail.chartVersion}`}</Descriptions.Item>
                      <Descriptions.Item label={isEn ? 'AppVersion' : '应用版本'}>{helmDetail.appVersion || '-'}</Descriptions.Item>
                      <Descriptions.Item label={isEn ? 'Revision' : '当前版本'}>{`#${helmDetail.revision}`}</Descriptions.Item>
                      <Descriptions.Item label={isEn ? 'Status' : '状态'}><StatusTag status={helmDetail.status} /></Descriptions.Item>
                    </Descriptions>
                    <Table<HelmRevisionItem>
                      size="small"
                      rowKey="revision"
                      pagination={false}
                      dataSource={helmDetail.revisions || []}
                      columns={[
                        {
                          title: isEn ? 'Rev' : '版本',
                          dataIndex: 'revision',
                          width: 80,
                          sorter: (a, b) => compareNumber(a.revision, b.revision),
                          render: (v: number) => `#${v}`,
                        },
                        {
                          title: isEn ? 'Status' : '状态',
                          dataIndex: 'status',
                          width: 115,
                          sorter: (a, b) => compareText(a.status, b.status),
                          render: (v: string) => <StatusTag status={v} />,
                        },
                        {
                          title: 'Chart',
                          dataIndex: 'chart',
                          width: 180,
                          ellipsis: true,
                          sorter: (a, b) => compareText(a.chart, b.chart),
                        },
                        {
                          title: isEn ? 'Description' : '变更说明',
                          dataIndex: 'description',
                          ellipsis: true,
                          sorter: (a, b) => compareText(a.description, b.description),
                        },
                        {
                          title: isEn ? 'Age' : '时间',
                          dataIndex: 'lastDeployed',
                          width: 90,
                          sorter: (a, b) => compareAge(a.lastDeployed, b.lastDeployed),
                          render: formatAge,
                        },
                      ]}
                    />
                  </Flex>
                ),
              },
              {
                key: 'values',
                label: isEn ? 'Values (Redacted)' : 'Values（已脱敏）',
                children: (
                  <Flex vertical gap={8}>
                    <Alert
                      type="info"
                      showIcon
                      message={isEn ? 'Keys matching password/secret/token/key/cert/tls are redacted automatically.' : '包含 password / secret / token / key / cert / tls 的键已自动脱敏为 <REDACTED>。'}
                    />
                    <YamlCodeEditor value={helmDetail.valuesYaml} readOnly height={420} locale={locale} />
                  </Flex>
                ),
              },
              {
                key: 'resources',
                label: `${isEn ? 'Resources' : '资源索引'} (${helmDetail.resources?.length || 0})`,
                children: (
                  <Table<HelmResourceRef>
                    size="small"
                    rowKey={(r) => `${r.kind}/${r.namespace || ''}/${r.name}`}
                    pagination={false}
                    dataSource={helmDetail.resources || []}
                    columns={[
                      {
                        title: 'Kind',
                        dataIndex: 'kind',
                        width: 150,
                        sorter: (a, b) => compareText(a.kind, b.kind),
                        render: (v: string) => <Tag>{v}</Tag>,
                      },
                      {
                        title: 'APIVersion',
                        dataIndex: 'apiVersion',
                        width: 170,
                        sorter: (a, b) => compareText(a.apiVersion, b.apiVersion),
                      },
                      {
                        title: 'Namespace',
                        dataIndex: 'namespace',
                        width: 130,
                        sorter: (a, b) => compareText(a.namespace, b.namespace),
                        render: (v?: string) => v || '-',
                      },
                      {
                        title: 'Name',
                        dataIndex: 'name',
                        ellipsis: true,
                        sorter: (a, b) => compareText(a.name, b.name),
                        render: (v: string) => <span className="mono-text">{v}</span>,
                      },
                    ]}
                  />
                ),
              },
              {
                key: 'notes',
                label: 'Notes',
                children: helmDetail.notes ? (
                  <div className="k8s-terminal k8s-terminal--wrap">{helmDetail.notes}</div>
                ) : (
                  <Empty description={isEn ? 'No notes' : '暂无 Notes'} />
                ),
              },
            ]}
          />
        ) : null}
      </Drawer>
    </Flex>
  );
};
