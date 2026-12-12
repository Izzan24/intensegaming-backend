import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ArticlesService } from './articles.service';
import { JwtAuthGuard, OptionalAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../auth/roles.decorator';

@Controller('articles')
export class ArticlesController {
  constructor(private readonly articlesService: ArticlesService) {}

  @Get()
  findAllPublic(
    @Query('category') category?: string,
    @Query('tag') tag?: string,
    @Query('q') q?: string,
    @Query('hero') hero?: string,
    @Query('limit') limit?: string,
  ) {
    return this.articlesService.findAllPublic({
      category,
      tag,
      q,
      hero,
      limit: limit ? Number(limit) : undefined,
    });
  }

  @Get('cms/list')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('super_admin', 'editor', 'author')
  findAllCms(
    @Req() req: any,
    @Query('status') status?: string,
    @Query('category') category?: string,
  ) {
    return this.articlesService.findAllCms(req.user, { status, category });
  }

  @Get('cms/:id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('super_admin', 'editor', 'author')
  findByIdCms(@Req() req: any, @Param('id') id: string) {
    return this.articlesService.findByIdForCms(id, req.user);
  }

  @Get(':slug/related')
  findRelated(@Param('slug') slug: string) {
    return this.articlesService.findRelated(slug);
  }

  @Get(':slug')
  @UseGuards(OptionalAuthGuard)
  findBySlug(@Req() req: any, @Param('slug') slug: string) {
    return this.articlesService.findBySlug(slug, req.user || null);
  }

  @Post()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('super_admin', 'editor', 'author')
  create(@Req() req: any, @Body() body: Record<string, any>) {
    return this.articlesService.create(req.user, body);
  }

  @Patch(':id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('super_admin', 'editor', 'author')
  update(
    @Req() req: any,
    @Param('id') id: string,
    @Body() body: Record<string, any>,
  ) {
    return this.articlesService.update(req.user, id, body);
  }

  @Delete(':id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('super_admin', 'editor', 'author')
  remove(@Req() req: any, @Param('id') id: string) {
    return this.articlesService.remove(req.user, id);
  }

  @Get(':id/review-comments')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('super_admin', 'editor', 'author')
  listReviewComments(@Req() req: any, @Param('id') id: string) {
    return this.articlesService.listReviewComments(id, req.user);
  }

  @Post(':id/review-comments')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('super_admin', 'editor', 'author')
  addReviewComment(
    @Req() req: any,
    @Param('id') id: string,
    @Body()
    body: {
      threadId?: string;
      highlightId: string;
      quoteText?: string;
      commentText: string;
      parentId?: string;
    },
  ) {
    return this.articlesService.addReviewComment(id, req.user, body);
  }

  @Patch(':id/review-comments/:commentId/resolve')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('super_admin', 'editor', 'author')
  resolveReviewComment(
    @Req() req: any,
    @Param('id') id: string,
    @Param('commentId') commentId: string,
    @Body('resolved') resolved: boolean,
  ) {
    return this.articlesService.toggleResolveReviewComment(
      id,
      commentId,
      req.user,
      resolved !== false,
    );
  }

  @Post(':slug/vote')
  @UseGuards(JwtAuthGuard)
  vote(
    @Req() req: any,
    @Param('slug') slug: string,
    @Body('score') score: number,
  ) {
    return this.articlesService.submitCommunityVote(
      slug,
      Number(score),
      req.user,
    );
  }
}
