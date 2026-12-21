export interface GatewayClientOptions {
  baseUrl: string;
  apiKey?: string;
  timeoutMs?: number;
}

export interface InstanceSummary {
  instanceName: string;
  state: 'open' | 'connecting' | 'close';
  owner?: string;
  hasCustomWebhook?: boolean;
}

export interface HealthResponse {
  status: string;
  service: string;
  version: string;
  brand: string;
  engine: string;
  dashboardUrl: string;
  docsUrl: string;
  startedAt: string;
  uptimeSeconds: number;
  instancesCount: number;
  connectedCount: number;
  instances: InstanceSummary[];
}

export interface ConnectResponse {
  instance: InstanceSummary;
  qrcode: {
    base64?: string;
    pairingCode?: string;
  };
  base64?: string;
  pairingCode?: string;
}

export interface SendMessageResponse {
  ok: boolean;
  id: string;
  key: { id: string };
  resolvedJid: string;
}

export interface SendMediaPayload {
  number: string;
  mediaType?: 'image' | 'document' | 'audio';
  media: string;
  caption?: string;
  fileName?: string;
  mimetype?: string;
}

export type BroadcastRecipient =
  | string
  | {
      number: string;
      vars?: Record<string, string | number>;
      [key: string]: unknown;
    };

export interface BroadcastOptions {
  minDelayMs?: number;
  maxDelayMs?: number;
  maxConsecutiveFailures?: number;
  typingMs?: number;
}

export interface BroadcastResponse {
  ok: boolean;
  totalTargets: number;
  sent: number;
  failed: number;
  abortedByFailures: boolean;
  results: Array<{ number: string; ok: boolean; id?: string; error?: string }>;
}

export interface InstanceWebhookConfig {
  instanceName: string;
  webhookUrl: string;
  hasSecret: boolean;
  ignoreGroups: boolean;
}

export interface AuditLogEntry {
  id: string;
  timestamp: string;
  instanceName: string;
  type: string;
  to: string;
  status: 'sent' | 'failed';
  preview: string;
  messageId?: string;
  error?: string;
}

export interface AuditResponse {
  kpis: {
    totalStored: number;
    sent24h: number;
    failed24h: number;
  };
  logs: AuditLogEntry[];
}

export declare function verifyWebhookSignature(
  rawBody: string | Buffer,
  signatureHeader: string | undefined,
  secret: string
): boolean;

export declare class WhatsAppGatewayClient {
  constructor(options: GatewayClientOptions);
  health(): Promise<HealthResponse>;
  listInstances(): Promise<{ instances: InstanceSummary[] }>;
  connect(instanceName: string, options?: { pairingPhone?: string }): Promise<ConnectResponse>;
  getStatus(instanceName: string): Promise<{ instance: InstanceSummary }>;
  disconnect(instanceName: string): Promise<{ status: string; instanceName: string }>;
  getInstanceWebhook(instanceName: string): Promise<InstanceWebhookConfig>;
  setInstanceWebhook(
    instanceName: string,
    payload: { webhookUrl?: string; webhookSecret?: string; ignoreGroups?: boolean }
  ): Promise<{ ok: boolean } & InstanceWebhookConfig>;
  testWebhook(payload?: {
    instanceName?: string;
    url?: string;
    secret?: string;
  }): Promise<{ ok: boolean; targetUrl: string; status?: number; latencyMs?: number; error?: string }>;
  checkNumbers(
    instanceName: string,
    numbers: string | string[]
  ): Promise<{
    ok: boolean;
    results: Array<{ input: string; normalized?: string; exists: boolean; jid: string | null }>;
  }>;
  sendText(
    instanceName: string,
    number: string,
    text: string,
    options?: { typingMs?: number }
  ): Promise<SendMessageResponse>;
  sendMedia(instanceName: string, payload: SendMediaPayload): Promise<SendMessageResponse>;
  sendBroadcast(
    instanceName: string,
    recipients: BroadcastRecipient[],
    template: string,
    options?: BroadcastOptions
  ): Promise<BroadcastResponse>;
  getAuditLogs(filters?: {
    instanceName?: string;
    status?: 'sent' | 'failed';
    type?: string;
    limit?: number;
  }): Promise<AuditResponse>;
  retryAuditLog(auditId: string): Promise<{ ok: boolean; id: string; resolvedJid: string }>;
}

export default WhatsAppGatewayClient;
