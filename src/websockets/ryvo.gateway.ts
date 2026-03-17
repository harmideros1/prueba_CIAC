import {
  WebSocketGateway,
  WebSocketServer,
  SubscribeMessage,
  OnGatewayConnection,
  OnGatewayDisconnect,
  ConnectedSocket,
  MessageBody,
  WsException,
} from '@nestjs/websockets';
import { Server, Socket } from 'socket.io';
import { Logger, UseGuards, Inject } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { OnEvent } from '@nestjs/event-emitter';
import { CACHE_MANAGER } from '@nestjs/cache-manager';
import { Cache } from 'cache-manager';

import { TrackingService } from '../modules/tracking/tracking.service';
import { MatchingService } from '../modules/matching/matching.service';
import { WS_EVENTS } from '../common/websocket/events';
import { UpdateLocationDto } from '../modules/tracking/dto/update-location.dto';
import { WsJwtGuard } from './guards/ws-jwt.guard';
import { WsChatMessageDto } from './dto/ws-chat-message.dto';
import { ChatService } from '../modules/chat/chat.service';

@WebSocketGateway({
  cors: {
    origin: process.env.FRONTEND_URL || 'http://localhost:5173',
    credentials: true,
  },
  transports: ['websocket', 'polling'], // Polling fallback for low-end devices
  pingTimeout: 60000,
  pingInterval: 25000,
})
export class RyvoGateway implements OnGatewayConnection, OnGatewayDisconnect {
  @WebSocketServer()
  private readonly server: Server;

  private readonly logger = new Logger(RyvoGateway.name);

  // Socket ID → User ID mapping (for disconnect cleanup)
  private readonly socketUserMap = new Map<string, string>();
  // User ID → Set of Socket IDs (user can have multiple devices)
  private readonly userSocketMap = new Map<string, Set<string>>();

  constructor(
    private readonly jwtService: JwtService,
    private readonly trackingService: TrackingService,
    private readonly matchingService: MatchingService,
    private readonly chatService: ChatService,
    @Inject(CACHE_MANAGER)
    private readonly cache: Cache,
  ) {}

  async handleConnection(client: Socket): Promise<void> {
    try {
      const token = this.extractToken(client);
      if (!token) throw new Error('No token provided');

      const payload = this.jwtService.verify(token);
      const userId = payload.sub;
      const userRole = payload.role;

      // Store connection mapping
      client.data.userId = userId;
      client.data.userRole = userRole;
      this.socketUserMap.set(client.id, userId);

      if (!this.userSocketMap.has(userId)) {
        this.userSocketMap.set(userId, new Set());
      }
      this.userSocketMap.get(userId).add(client.id);

      // Join user's personal room (for targeted notifications)
      await client.join(`user:${userId}`);

      // Join role-based room
      await client.join(`role:${userRole}`);

      client.emit(WS_EVENTS.AUTHENTICATED, { userId, userRole });
      this.logger.debug(`Client connected: ${client.id} → user ${userId}`);
    } catch (error) {
      this.logger.warn(`Connection rejected: ${error.message}`);
      client.emit(WS_EVENTS.ERROR, { message: 'Authentication failed' });
      client.disconnect(true);
    }
  }

  async handleDisconnect(client: Socket): Promise<void> {
    const userId = this.socketUserMap.get(client.id);
    if (!userId) return;

    this.socketUserMap.delete(client.id);
    const userSockets = this.userSocketMap.get(userId);
    if (userSockets) {
      userSockets.delete(client.id);
      if (userSockets.size === 0) {
        this.userSocketMap.delete(userId);

        // If driver, remove from location cache
        if (client.data.userRole === 'driver') {
          await this.trackingService.removeDriverFromCache(userId);
          this.logger.debug(`Driver ${userId} went offline`);
        }
      }
    }

    this.logger.debug(`Client disconnected: ${client.id}`);
  }

  // ---- Location Updates ----

  @SubscribeMessage(WS_EVENTS.DRIVER_LOCATION_UPDATE)
  async handleLocationUpdate(
    @ConnectedSocket() client: Socket,
    @MessageBody() dto: UpdateLocationDto,
  ) {
    if (client.data.userRole !== 'driver') {
      throw new WsException('Only drivers can send location updates');
    }

    const result = await this.trackingService.updateDriverLocation(
      client.data.userId,
      dto,
    );

    return { event: WS_EVENTS.DRIVER_LOCATION_UPDATE, data: result };
  }

  // ---- Ride Matching ----

  @SubscribeMessage(WS_EVENTS.RIDE_INVITATION_ACCEPTED)
  async handleInvitationAccepted(
    @ConnectedSocket() client: Socket,
    @MessageBody() body: { rideId: string },
  ) {
    if (client.data.userRole !== 'driver') {
      throw new WsException('Only drivers can accept invitations');
    }

    const accepted = await this.matchingService.acceptInvitation(
      client.data.userId,
      body.rideId,
    );

    return { event: WS_EVENTS.RIDE_INVITATION_ACCEPTED, data: { accepted } };
  }

  @SubscribeMessage(WS_EVENTS.RIDE_INVITATION_REJECTED)
  async handleInvitationRejected(
    @ConnectedSocket() client: Socket,
    @MessageBody() body: { rideId: string },
  ) {
    if (client.data.userRole !== 'driver') {
      throw new WsException('Only drivers can reject invitations');
    }

    await this.matchingService.rejectInvitation(client.data.userId, body.rideId);
    return { event: WS_EVENTS.RIDE_INVITATION_REJECTED, data: { success: true } };
  }

  // ---- Ride Rooms ----

  @SubscribeMessage('join-ride')
  async handleJoinRide(
    @ConnectedSocket() client: Socket,
    @MessageBody() body: { rideId: string },
  ) {
    // TODO: Validate user is part of this ride
    await client.join(`ride:${body.rideId}`);
    return { event: 'joined-ride', data: { rideId: body.rideId } };
  }

  // ---- Chat ----

  @SubscribeMessage(WS_EVENTS.CHAT_MESSAGE)
  async handleChatMessage(
    @ConnectedSocket() client: Socket,
    @MessageBody() dto: WsChatMessageDto,
  ) {
    const message = await this.chatService.saveMessage(
      client.data.userId,
      client.data.userRole,
      dto,
    );

    // Broadcast to ride room (driver + passenger)
    this.server.to(`ride:${dto.rideId}`).emit(WS_EVENTS.CHAT_MESSAGE, message);

    return { event: WS_EVENTS.CHAT_MESSAGE, data: message };
  }

  // ---- Safety ----

  @SubscribeMessage(WS_EVENTS.SAFETY_SOS)
  async handleSos(@ConnectedSocket() client: Socket, @MessageBody() body: any) {
    this.logger.warn(`SOS triggered by user ${client.data.userId}`);

    // Notify admin room
    this.server.to('role:admin').emit(WS_EVENTS.SAFETY_SOS, {
      userId: client.data.userId,
      role: client.data.userRole,
      location: body.location,
      timestamp: new Date().toISOString(),
    });

    // TODO: Trigger SMS to emergency contacts + platform alert
  }

  // ---- Event Handlers (from EventEmitter → Broadcast to WebSocket) ----

  @OnEvent(WS_EVENTS.RIDE_INVITATION)
  handleRideInvitationEvent(data: { driverId: string; payload: any }) {
    this.server.to(`user:${data.driverId}`).emit(WS_EVENTS.RIDE_INVITATION, data.payload);
  }

  @OnEvent(WS_EVENTS.RIDE_DRIVER_ASSIGNED)
  handleDriverAssignedEvent(data: { rideId: string; driverId: string }) {
    this.server.to(`ride:${data.rideId}`).emit(WS_EVENTS.RIDE_DRIVER_ASSIGNED, data);
  }

  @OnEvent(WS_EVENTS.TRACKING_UPDATE)
  handleTrackingUpdateEvent(data: any) {
    if (data.activeRideId) {
      this.server.to(`ride:${data.activeRideId}`).emit(WS_EVENTS.TRACKING_UPDATE, data);
    }
  }

  @OnEvent(WS_EVENTS.GPS_MOCK_DETECTED)
  handleGpsMockEvent(data: { driverId: string }) {
    this.server.to('role:admin').emit(WS_EVENTS.GPS_MOCK_DETECTED, data);
  }

  @OnEvent(WS_EVENTS.SURGE_UPDATE)
  handleSurgeUpdateEvent(data: any) {
    // Broadcast surge updates to all connected clients in the city
    this.server.emit(WS_EVENTS.SURGE_UPDATE, data);
  }

  @OnEvent(WS_EVENTS.NOTIFICATION)
  handleNotificationEvent(data: { userId: string; notification: any }) {
    this.server.to(`user:${data.userId}`).emit(WS_EVENTS.NOTIFICATION, data.notification);
  }

  // ---- Helpers ----

  private extractToken(client: Socket): string | null {
    const authHeader = client.handshake.headers.authorization;
    if (authHeader?.startsWith('Bearer ')) {
      return authHeader.slice(7);
    }
    return (client.handshake.auth?.token as string) || null;
  }

  sendToUser(userId: string, event: string, data: any): void {
    this.server.to(`user:${userId}`).emit(event, data);
  }

  sendToRide(rideId: string, event: string, data: any): void {
    this.server.to(`ride:${rideId}`).emit(event, data);
  }

  getOnlineDriversCount(): number {
    return [...this.userSocketMap.keys()].length;
  }
}
