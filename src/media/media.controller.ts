import {
  BadRequestException,
  Controller,
  Get,
  InternalServerErrorException,
  Post,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import sharp from 'sharp';
import { SupabaseService } from '../supabase/supabase.service';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../auth/roles.decorator';

@Controller('media')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('super_admin', 'editor', 'author')
export class MediaController {
  constructor(private readonly supabaseService: SupabaseService) {}

  @Get()
  async listLibrary() {
    const supabase = this.supabaseService.getClient();
    const { data, error } = await supabase.storage
      .from('intense-media')
      .list('images', {
        limit: 40,
        sortBy: { column: 'created_at', order: 'desc' },
      });

    if (error || !data) return [];

    return data
      .filter((f) => f.name && !f.name.startsWith('.'))
      .map((file) => {
        const path = `images/${file.name}`;
        const { data: pub } = supabase.storage
          .from('intense-media')
          .getPublicUrl(path);
        return {
          name: file.name,
          url: pub.publicUrl,
          createdAt: file.created_at,
        };
      });
  }

  @Post('upload')
  @UseInterceptors(
    FileInterceptor('file', {
      storage: memoryStorage(),
      limits: { fileSize: 50 * 1024 * 1024 },
    }),
  )
  async uploadFile(@UploadedFile() file: Express.Multer.File) {
    if (!file) {
      throw new BadRequestException('File tidak ditemukan dalam request.');
    }

    const allowedMime = [
      'image/jpeg',
      'image/png',
      'image/webp',
      'image/gif',
      'video/mp4',
      'video/webm',
      'video/ogg',
    ];

    if (!allowedMime.includes(file.mimetype)) {
      throw new BadRequestException(
        'Format file tidak didukung. Gunakan JPG, PNG, WebP, GIF, MP4, atau WebM.',
      );
    }

    const baseName = file.originalname
      .replace(/\.[^/.]+$/, '')
      .replace(/[^a-zA-Z0-9_-]/g, '_')
      .slice(0, 60);

    let uploadBuffer = file.buffer;
    let contentType = file.mimetype;
    let folder = file.mimetype.startsWith('video/') ? 'videos' : 'images';
    let ext = file.originalname.split('.').pop()?.toLowerCase() || 'bin';
    const originalSize = file.size || file.buffer.length;

    // Auto-optimize & convert raster images (JPG/PNG/WebP) to compressed WebP for CDN delivery
    if (
      ['image/jpeg', 'image/png', 'image/webp'].includes(file.mimetype)
    ) {
      uploadBuffer = await sharp(file.buffer)
        .rotate()
        .resize({ width: 1600, withoutEnlargement: true })
        .webp({ quality: 82 })
        .toBuffer();
      contentType = 'image/webp';
      ext = 'webp';
      folder = 'images';
    }

    const filePath = `${folder}/${Date.now()}-${baseName}.${ext}`;
    const supabase = this.supabaseService.getClient();

    const { error } = await supabase.storage
      .from('intense-media')
      .upload(filePath, uploadBuffer, {
        contentType,
        cacheControl: '31536000',
        upsert: false,
      });

    if (error) {
      throw new InternalServerErrorException(
        `Gagal mengunggah ke Supabase Storage: ${error.message}`,
      );
    }

    const { data: publicUrlData } = supabase.storage
      .from('intense-media')
      .getPublicUrl(filePath);

    const optimizedSize = uploadBuffer.length;
    const savedPercent =
      originalSize > 0
        ? Math.max(
            0,
            Math.round(((originalSize - optimizedSize) / originalSize) * 100),
          )
        : 0;

    return {
      url: publicUrlData.publicUrl,
      fileName: `${baseName}.${ext}`,
      mimeType: contentType,
      originalSize,
      optimizedSize,
      savedPercent,
    };
  }
}
