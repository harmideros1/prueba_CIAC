import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { getQueueToken } from '@nestjs/bull';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { CACHE_MANAGER } from '@nestjs/cache-manager';
import { MatchingService } from './matching.service';
import { Ride } from '../rides/entities/ride.entity';
import { DriverInvitation } from './entities/driver-invitation.entity';
import { MATCHING_CONFIG } from '../../common/constants';

const mockRideRepository = {
  findOne: jest.fn(),
  save: jest.fn(),
  update: jest.fn(),
  manager: {
    transaction: jest.fn(),
  },
};

const mockInvitationRepository = {
  findOne: jest.fn(),
  find: jest.fn(),
  create: jest.fn(),
  save: jest.fn(),
  update: jest.fn(),
};

const mockQueue = {
  add: jest.fn().mockResolvedValue({ id: 'job-id' }),
  getJob: jest.fn(),
};

const mockCacheManager = {
  get: jest.fn(),
  set: jest.fn(),
};

const mockEventEmitter = {
  emit: jest.fn(),
};

describe('MatchingService', () => {
  let service: MatchingService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        MatchingService,
        { provide: getRepositoryToken(Ride), useValue: mockRideRepository },
        { provide: getRepositoryToken(DriverInvitation), useValue: mockInvitationRepository },
        { provide: getQueueToken('ride-matching'), useValue: mockQueue },
        { provide: CACHE_MANAGER, useValue: mockCacheManager },
        { provide: EventEmitter2, useValue: mockEventEmitter },
      ],
    }).compile();

    service = module.get<MatchingService>(MatchingService);
    jest.clearAllMocks();
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('startDriverSearch', () => {
    it('should enqueue search-round and search-timeout jobs', async () => {
      const mockRide = {
        id: 'ride-id',
        pickupLat: 4.710989,
        pickupLng: -74.072092,
        serviceTypeId: 'service-type-id',
        vehicleTypeId: 'vehicle-type-id',
      } as any;

      await service.startDriverSearch(mockRide);

      expect(mockQueue.add).toHaveBeenCalledTimes(2);
      expect(mockQueue.add).toHaveBeenCalledWith(
        'search-round',
        expect.objectContaining({ rideId: 'ride-id', round: 0 }),
        expect.objectContaining({ delay: 0 }),
      );
      expect(mockQueue.add).toHaveBeenCalledWith(
        'search-timeout',
        { rideId: 'ride-id' },
        expect.objectContaining({ delay: MATCHING_CONFIG.MAX_TOTAL_WAIT_MS }),
      );
    });
  });

  describe('acceptInvitation', () => {
    it('should return false if ride is not in searching status', async () => {
      mockRideRepository.manager.transaction.mockImplementation(async (cb) => {
        return cb({
          findOne: jest.fn().mockResolvedValue(null), // No ride found with 'searching' status
          update: jest.fn(),
          save: jest.fn(),
        });
      });

      const result = await service.acceptInvitation('driver-id', 'ride-id');
      expect(result).toBe(false);
    });

    it('should return false if invitation is expired', async () => {
      const expiredDate = new Date(Date.now() - 10000); // 10 seconds ago
      mockRideRepository.manager.transaction.mockImplementation(async (cb) => {
        return cb({
          findOne: jest.fn()
            .mockResolvedValueOnce({ id: 'ride-id', status: 'searching' }) // ride found
            .mockResolvedValueOnce({ driverId: 'driver-id', expiresAt: expiredDate }), // expired invitation
          update: jest.fn(),
          save: jest.fn(),
        });
      });

      const result = await service.acceptInvitation('driver-id', 'ride-id');
      expect(result).toBe(false);
    });
  });

  describe('rejectInvitation', () => {
    it('should update invitation status to rejected', async () => {
      mockInvitationRepository.update.mockResolvedValue({ affected: 1 });

      await service.rejectInvitation('driver-id', 'ride-id');

      expect(mockInvitationRepository.update).toHaveBeenCalledWith(
        { rideId: 'ride-id', driverId: 'driver-id', status: 'pending' },
        { status: 'rejected' },
      );
    });
  });
});
