import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { CommentsService } from './comments.service';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../auth/roles.decorator';

@Controller('comments')
export class CommentsController {
  constructor(private readonly commentsService: CommentsService) {}

  @Get('moderation')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('super_admin', 'editor')
  listModeration() {
    return this.commentsService.listModeration();
  }

  @Get(':slug')
  listBySlug(@Param('slug') slug: string) {
    return this.commentsService.listBySlug(slug);
  }

  @Post(':slug')
  @UseGuards(JwtAuthGuard)
  create(
    @Req() req: any,
    @Param('slug') slug: string,
    @Body() body: { content: string; website?: string },
  ) {
    return this.commentsService.create(slug, req.user, body);
  }

  @Patch(':id/flag')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('super_admin', 'editor')
  toggleFlag(@Param('id') id: string, @Body('flagged') flagged: boolean) {
    return this.commentsService.toggleFlag(id, Boolean(flagged));
  }

  @Delete(':id')
  @UseGuards(JwtAuthGuard)
  remove(@Req() req: any, @Param('id') id: string) {
    return this.commentsService.remove(id, req.user);
  }
}
