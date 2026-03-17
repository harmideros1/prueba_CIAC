import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { ConflictException, UnauthorizedException } from '@nestjs/common';
import { AuthService } from './auth.service';
import { OtpService } from './otp.service';
import { User } from '../users/entities/user.entity';
import { RefreshToken } from './entities/refresh-token.entity';
import { OtpCode } from './entities/otp-code.entity';
import { UserStatus } from '../users/entities/user.entity';
import { UserRole } from './entities/user-role.enum';
import * as bcrypt from 'bcryptjs';

const mockUserRepository = {
  findOne: jest.fn(),
  create: jest.fn(),
  save: jest.fn(),
  update: jest.fn(),
};

const mockRefreshTokenRepository = {
  findOne: jest.fn(),
  save: jest.fn(),
  update: jest.fn(),
};

const mockOtpRepository = {
  findOne: jest.fn(),
  save: jest.fn(),
  update: jest.fn(),
  increment: jest.fn(),
};

const mockJwtService = {
  sign: jest.fn().mockReturnValue('mock-jwt-token'),
};

const mockOtpService = {
  sendEmailOtp: jest.fn(),
  sendSmsOtp: jest.fn(),
  validateOtp: jest.fn(),
};

const mockConfigService = {
  get: jest.fn(),
};

describe('AuthService', () => {
  let service: AuthService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AuthService,
        { provide: getRepositoryToken(User), useValue: mockUserRepository },
        { provide: getRepositoryToken(RefreshToken), useValue: mockRefreshTokenRepository },
        { provide: getRepositoryToken(OtpCode), useValue: mockOtpRepository },
        { provide: JwtService, useValue: mockJwtService },
        { provide: ConfigService, useValue: mockConfigService },
        { provide: OtpService, useValue: mockOtpService },
      ],
    }).compile();

    service = module.get<AuthService>(AuthService);
    jest.clearAllMocks();
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('register', () => {
    const registerDto = {
      email: 'test@ryvo.app',
      firstName: 'Juan',
      lastName: 'Pérez',
      password: 'SecurePass123!',
      countryCode: 'CO',
    };

    it('should register a new user successfully', async () => {
      mockUserRepository.findOne.mockResolvedValue(null);
      mockUserRepository.create.mockReturnValue({ id: 'user-id', ...registerDto });
      mockUserRepository.save.mockResolvedValue({ id: 'user-id', ...registerDto });
      mockOtpService.sendEmailOtp.mockResolvedValue(undefined);

      const result = await service.register(registerDto);

      expect(result.message).toContain('Registration successful');
      expect(mockUserRepository.save).toHaveBeenCalledTimes(1);
      expect(mockOtpService.sendEmailOtp).toHaveBeenCalledWith('user-id', registerDto.email);
    });

    it('should throw ConflictException if email already exists', async () => {
      mockUserRepository.findOne.mockResolvedValueOnce({ id: 'existing-user' });

      await expect(service.register(registerDto)).rejects.toThrow(ConflictException);
    });
  });

  describe('login', () => {
    const loginDto = { email: 'test@ryvo.app', password: 'SecurePass123!' };

    it('should login successfully with valid credentials', async () => {
      const hashedPassword = await bcrypt.hash('SecurePass123!', 12);
      const mockUser = {
        id: 'user-id',
        email: 'test@ryvo.app',
        passwordHash: hashedPassword,
        status: UserStatus.ACTIVE,
        emailVerified: true,
        phoneVerified: false,
        role: UserRole.PASSENGER,
        firstName: 'Juan',
        lastName: 'Pérez',
        profilePhotoUrl: null,
        rating: 5.0,
      };

      mockUserRepository.findOne.mockResolvedValue(mockUser);
      mockRefreshTokenRepository.save.mockResolvedValue({});

      const result = await service.login(loginDto);

      expect(result.accessToken).toBe('mock-jwt-token');
      expect(result.user.email).toBe('test@ryvo.app');
    });

    it('should throw UnauthorizedException with wrong password', async () => {
      const hashedPassword = await bcrypt.hash('CorrectPassword', 12);
      mockUserRepository.findOne.mockResolvedValue({
        id: 'user-id',
        email: 'test@ryvo.app',
        passwordHash: hashedPassword,
        status: UserStatus.ACTIVE,
        emailVerified: true,
      });

      await expect(service.login(loginDto)).rejects.toThrow(UnauthorizedException);
    });

    it('should throw UnauthorizedException if user not found', async () => {
      mockUserRepository.findOne.mockResolvedValue(null);
      await expect(service.login(loginDto)).rejects.toThrow(UnauthorizedException);
    });
  });

  describe('refreshTokens', () => {
    it('should return new tokens for valid refresh token', async () => {
      const mockUser = {
        id: 'user-id',
        role: UserRole.PASSENGER,
        status: UserStatus.ACTIVE,
        email: 'test@ryvo.app',
        firstName: 'Juan',
        lastName: 'Pérez',
        profilePhotoUrl: null,
        rating: 5.0,
      };
      mockRefreshTokenRepository.findOne.mockResolvedValue({
        token: 'valid-refresh-token',
        isRevoked: false,
        expiresAt: new Date(Date.now() + 86400000),
        user: mockUser,
      });
      mockRefreshTokenRepository.save.mockResolvedValue({});
      mockRefreshTokenRepository.save.mockResolvedValue({});

      const result = await service.refreshTokens('valid-refresh-token');
      expect(result.accessToken).toBe('mock-jwt-token');
    });

    it('should throw UnauthorizedException for expired refresh token', async () => {
      mockRefreshTokenRepository.findOne.mockResolvedValue({
        token: 'expired-token',
        isRevoked: false,
        expiresAt: new Date(Date.now() - 86400000), // Past
      });

      await expect(service.refreshTokens('expired-token')).rejects.toThrow(UnauthorizedException);
    });
  });
});
