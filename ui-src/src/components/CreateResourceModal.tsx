import React, { useState } from 'react';
import { Alert, Button, Flex, Modal, Select, Space, Tag, message } from 'antd';
import yaml from 'js-yaml';
import { invokeRPC } from '../bridge/dbx';
import { useWorkbench } from '../context/WorkbenchContext';
import { YamlCodeEditor } from './YamlCodeEditor';

const TEMPLATES: Record<string, string> = {
  ConfigMap: `apiVersion: v1
kind: ConfigMap
metadata:
  name: app-config
data:
  APP_ENV: "production"
  LOG_LEVEL: "info"
`,
  Deployment: `apiVersion: apps/v1
kind: Deployment
metadata:
  name: demo-web
spec:
  replicas: 2
  selector:
    matchLabels:
      app: demo-web
  template:
    metadata:
      labels:
        app: demo-web
    spec:
      containers:
        - name: web
          image: nginx:1.27
          ports:
            - containerPort: 80
`,
  Service: `apiVersion: v1
kind: Service
metadata:
  name: demo-web
spec:
  selector:
    app: demo-web
  ports:
    - port: 80
      targetPort: 80
`,
  CronJob: `apiVersion: batch/v1
kind: CronJob
metadata:
  name: nightly-cleanup
spec:
  schedule: "0 2 * * *"
  jobTemplate:
    spec:
      template:
        spec:
          restartPolicy: OnFailure
          containers:
            - name: job
              image: busybox:1.36
              command: ["echo", "done"]
`,
  HPA: `apiVersion: autoscaling/v2
kind: HorizontalPodAutoscaler
metadata:
  name: demo-web-hpa
spec:
  scaleTargetRef:
    apiVersion: apps/v1
    kind: Deployment
    name: demo-web
  minReplicas: 2
  maxReplicas: 10
  metrics:
    - type: Resource
      resource:
        name: cpu
        target:
          type: Utilization
          averageUtilization: 75
`,
};

export const CreateResourceModal: React.FC = () => {
  const { connectionId, namespace, createResourceOpen, closeCreateResource, locale, triggerRefresh } = useWorkbench();
  const isEn = locale === 'en';
  const [content, setContent] = useState(TEMPLATES.ConfigMap);
  const [busyMode, setBusyMode] = useState<'dryRun' | 'create' | null>(null);
  const [error, setError] = useState('');
  const [results, setResults] = useState<Array<{ ok: boolean; label: string }>>([]);

  const submitDocs = async (dryRun: boolean) => {
    setError('');
    setResults([]);
    let docs: unknown[] = [];
    try {
      docs = yaml.loadAll(content).filter((d) => d && typeof d === 'object' && !Array.isArray(d));
    } catch (err) {
      setError(`${isEn ? 'YAML parse error' : 'YAML 解析错误'}: ${err instanceof Error ? err.message : String(err)}`);
      return;
    }
    if (docs.length === 0) {
      setError(isEn ? 'No valid Kubernetes YAML document found.' : '未检测到有效的 Kubernetes YAML 对象。');
      return;
    }

    setBusyMode(dryRun ? 'dryRun' : 'create');
    const out: Array<{ ok: boolean; label: string }> = [];
    for (const doc of docs) {
      const obj = doc as Record<string, any>;
      const desc = `${obj.kind || '?'}/${obj.metadata?.name || '?'}`;
      try {
        await invokeRPC('k8s/resource/create', {
          connectionId,
          manifest: obj,
          defaultNamespace: namespace || 'default',
          dryRun,
        });
        out.push({ ok: true, label: `${dryRun ? '[Dry-Run OK]' : '[Created]'} ${desc}` });
      } catch (err) {
        out.push({ ok: false, label: `${desc}: ${err instanceof Error ? err.message : String(err)}` });
      }
    }
    setResults(out);
    setBusyMode(null);

    if (!dryRun && out.every((r) => r.ok)) {
      message.success(isEn ? `Created ${out.length} resource(s)` : `成功创建 ${out.length} 个资源`);
      triggerRefresh();
    }
  };

  const isBusy = busyMode !== null;

  return (
    <Modal
      width={800}
      open={createResourceOpen}
      onCancel={() => { if (isBusy) return; setError(''); setResults([]); closeCreateResource(); }}
      title={
        <Space size={10}>
          <span>{isEn ? 'Create Resource from YAML' : '从 YAML 新建资源'}</span>
          <Tag color="cyan">{`ns: ${namespace || 'default'}`}</Tag>
        </Space>
      }
      footer={[
        <Button key="close" disabled={isBusy} onClick={closeCreateResource}>{isEn ? 'Close' : '关闭'}</Button>,
        <Button key="dry" loading={busyMode === 'dryRun'} disabled={busyMode === 'create'} onClick={() => void submitDocs(true)}>
          {isEn ? 'Dry-Run Validate' : 'Dry-Run 预检'}
        </Button>,
        <Button key="apply" type="primary" loading={busyMode === 'create'} disabled={busyMode === 'dryRun'} onClick={() => void submitDocs(false)}>
          {isEn ? 'Create' : '确认创建'}
        </Button>,
      ]}
    >
      <Flex vertical gap={10}>
        <Flex align="center" justify="space-between" wrap gap={8}>
          <Select
            size="small"
            style={{ width: 200 }}
            placeholder={isEn ? 'Load template...' : '选择示例模板...'}
            onChange={(tpl) => {
              setContent(TEMPLATES[tpl] || '');
              setError('');
              setResults([]);
            }}
            options={Object.keys(TEMPLATES).map((k) => ({ value: k, label: k }))}
          />
          <Tag color="default">
            {isEn ? 'Supports multi-document YAML (---). Secret blocked.' : '支持 --- 多文档 YAML；已禁止通用创建 Secret。'}
          </Tag>
        </Flex>

        {error && <Alert type="error" showIcon message={error} />}
        {results.length > 0 && (
          <Alert
            type={results.every((r) => r.ok) ? 'success' : 'warning'}
            showIcon
            message={results.map((r) => r.label).join(' · ')}
          />
        )}

        <YamlCodeEditor value={content} onChange={setContent} height={380} locale={locale} />
      </Flex>
    </Modal>
  );
};
