import { BadRequestException, Injectable, NotFoundException, StreamableFile } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import sharp from 'sharp';
import { PrismaService } from '../../database/prisma.service';

// Stockage local : développement seulement. En production, stockage objet S3.
const dir = () => process.env.UPLOAD_DIR || 'uploads';

@Injectable()
export class PhotosService {
  constructor(private readonly prisma: PrismaService) {}

  async add(userId: string, reportId: string, file?: { buffer: Buffer }) {
    const report = await this.prisma.report.findFirst({
      where: { id: reportId, userId },
      include: { _count: { select: { photos: true } } },
    });
    if (!report) throw new NotFoundException();
    if (report._count.photos >= 3) throw new BadRequestException('3 photos au maximum.');
    let image: Buffer;
    try {
      // Le réencodage vérifie le contenu réel et supprime les métadonnées EXIF (dont le GPS).
      image = await sharp(file!.buffer).rotate().resize(1600, 1600, { fit: 'inside', withoutEnlargement: true }).jpeg().toBuffer();
    } catch {
      throw new BadRequestException('Image invalide.');
    }
    const id = randomUUID();
    await mkdir(dir(), { recursive: true });
    await writeFile(join(dir(), `${id}.jpg`), image);
    await this.prisma.reportPhoto.create({ data: { id, reportId } });
    return { id };
  }

  async read(id: string, userId?: string, territoryId?: string) {
    const photo = await this.prisma.reportPhoto.findFirst({ where: { id, report: { userId, territoryId } } });
    if (!photo) throw new NotFoundException();
    return new StreamableFile(createReadStream(join(dir(), `${photo.id}.jpg`)), { type: 'image/jpeg' });
  }
}
