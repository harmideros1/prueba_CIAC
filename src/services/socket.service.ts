import { io, Socket } from 'socket.io-client';
import * as SecureStore from 'expo-secure-store';
import { WS_EVENTS } from '@ryvo/shared';

class SocketService {
  private socket: Socket | null = null;
  private reconnectAttempts = 0;
  private readonly maxReconnectAttempts = 10;

  async connect(serverUrl: string): Promise<void> {
    const token = await SecureStore.getItemAsync('access_token');
    if (!token) throw new Error('No auth token available');

    this.socket = io(serverUrl, {
      auth: { token },
      transports: ['websocket', 'polling'], // websocket primero, polling como fallback
      reconnection: true,
      reconnectionAttempts: this.maxReconnectAttempts,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 15000,
      timeout: 20000,
    });

    this.socket.on(WS_EVENTS.CONNECT, () => {
      console.log('[Socket] Connected');
      this.reconnectAttempts = 0;
    });

    this.socket.on(WS_EVENTS.DISCONNECT, (reason) => {
      console.log(`[Socket] Disconnected: ${reason}`);
    });

    this.socket.on(WS_EVENTS.ERROR, (error) => {
      console.error('[Socket] Error:', error);
    });

    this.socket.on('reconnect_attempt', (attempt) => {
      this.reconnectAttempts = attempt;
      console.log(`[Socket] Reconnect attempt ${attempt}/${this.maxReconnectAttempts}`);
    });
  }

  disconnect(): void {
    if (this.socket) {
      this.socket.disconnect();
      this.socket = null;
    }
  }

  emit(event: string, data?: any): void {
    if (!this.socket?.connected) {
      console.warn(`[Socket] Cannot emit ${event}: not connected`);
      return;
    }
    this.socket.emit(event, data);
  }

  on(event: string, handler: (...args: any[]) => void): void {
    this.socket?.on(event, handler);
  }

  off(event: string, handler?: (...args: any[]) => void): void {
    this.socket?.off(event, handler);
  }

  joinRoom(room: string): void {
    this.socket?.emit('join-ride', { rideId: room });
  }

  get isConnected(): boolean {
    return this.socket?.connected ?? false;
  }
}

export const socketService = new SocketService();
