import { Injectable, Logger, Module, ServiceUnavailableException } from '@nestjs/common';

@Injectable()
export class SmsService {
  private readonly logger = new Logger(SmsService.name);

  async send(to: string, content: string, messageId: string): Promise<void> {
    if (process.env.SMS_DRIVER !== 'wassoya') {
      this.logger.warn(`[SMS simulé] ${to} : ${content}`);
      return;
    }
    try {
      const res = await fetch(`${process.env.WASSOYA_BASE_URL!.replace(/\/$/, '')}/sms/messages`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${process.env.WASSOYA_API_KEY}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ from: process.env.WASSOYA_SENDER, to, content, messageId }),
        signal: AbortSignal.timeout(10_000),
      });
      const body = (await res.json()) as { success?: boolean; error?: string };
      if (!res.ok || !body.success) throw new Error(`${res.status} ${body.error ?? ''}`);
    } catch (error) {
      // Ni le numéro ni le code ne sont journalisés.
      this.logger.error(`Envoi Wassoya échoué (${messageId}) : ${(error as Error).message}`);
      throw new ServiceUnavailableException("Impossible d'envoyer le SMS. Réessayez plus tard.");
    }
  }
}

@Module({ providers: [SmsService], exports: [SmsService] })
export class SmsModule {}
