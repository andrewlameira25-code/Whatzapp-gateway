export interface GatewayClientOptions {
  baseUrl: string;
  apiKey?: string;
  timeoutMs?: number;
}

export interface InstanceSummary {
  instanceName: string;
  state: 'open' | 'connecting' | 'close';
  owner?: string;
}

export interface HealthResponse {
  status: string;
  service: string;
  brand: string;
  engine: string;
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
}

export interface BroadcastResponse {
  ok: boolean;
  totalTargets: number;
  sent: number;
  failed: number;
  abortedByFailures: boolean;
  results: Array<{ number: string; ok: boolean; id?: string; error?: string }>;
}

export declare class WhatsAppGatewayClient {
  constructor(options: GatewayClientOptions);
  health(): Promise<HealthResponse>;
  listInstances(): Promise<{ instances: InstanceSummary[] }>;
  connect(instanceName: string, options?: { pairingPhone?: string }): Promise<ConnectResponse>;
  getStatus(instanceName: string): Promise<{ instance: InstanceSummary }>;
  disconnect(instanceName: string): Promise<{ status: string; instanceName: string }>;
  sendText(instanceName: string, number: string, text: string): Promise<SendMessageResponse>;
  sendMedia(instanceName: string, payload: SendMediaPayload): Promise<SendMessageResponse>;
  sendBroadcast(
    instanceName: string,
    recipients: BroadcastRecipient[],
    template: string,
    options?: BroadcastOptions
  ): Promise<BroadcastResponse>;
}

export default WhatsAppGatewayClient;
