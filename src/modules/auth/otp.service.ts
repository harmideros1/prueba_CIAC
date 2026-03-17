import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ConfigService } from '@nestjs/config';
import { OtpCode, OtpMethod } from './entities/otp-code.entity';

@Injectable()
export class OtpService {
  private readonly logger = new Logger(OtpService.name);

  constructor(
    @InjectRepository(OtpCode)
    private readonly otpRepo: Repository<OtpCode>,
    private readonly config: ConfigService,
  ) {}

  private generateCode(length = 6): string {
    return Math.floor(Math.random() * 10 ** length)
      .toString()
      .padStart(length, '0');
  }

  async sendEmailOtp(userId: string, email: string): Promise<void> {
    const code = this.generateCode(6);
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000); // 10 min

    // Invalidate previous codes
    await this.otpRepo.update({ userId, method: OtpMethod.EMAIL, isUsed: false }, { isUsed: true });

    await this.otpRepo.save({ userId, code, method: OtpMethod.EMAIL, expiresAt });

    this.logger.debug(`OTP for ${email}: ${code}`); // Remove in production
    // TODO: Queue email via @nestjs/bull → NotificationsModule
  }

  async sendSmsOtp(userId: string, phone: string): Promise<void> {
    const code = this.generateCode(6);
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000);

    await this.otpRepo.update({ userId, method: OtpMethod.SMS, isUsed: false }, { isUsed: true });
    await this.otpRepo.save({ userId, code, method: OtpMethod.SMS, expiresAt });

    this.logger.debug(`OTP SMS for ${phone}: ${code}`);
    // TODO: Send via Twilio through NotificationsModule
  }

  async validateOtp(userId: string, code: string, method: string): Promise<boolean> {
    const otp = await this.otpRepo.findOne({
      where: {
        userId,
        method: method as OtpMethod,
        isUsed: false,
      },
      order: { createdAt: 'DESC' },
    });

    if (!otp) return false;
    if (otp.expiresAt < new Date()) {
      await this.otpRepo.update(otp.id, { isUsed: true });
      return false;
    }
    if (otp.attempts >= 5) return false;

    if (otp.code !== code) {
      await this.otpRepo.increment({ id: otp.id }, 'attempts', 1);
      return false;
    }

    await this.otpRepo.update(otp.id, { isUsed: true });
    return true;
  }
}
