import { ChangeDetectionStrategy, ChangeDetectorRef, Component, OnInit } from '@angular/core';
import { Product } from '../../../core/models/product.model';
import { CatalogService } from '../../../core/services/catalog.service';

// Hardcoded social links (kept in the frontend by decision; admin-configurable later if needed).
export const WHATSAPP_CHANNEL_URL = 'https://whatsapp.com/channel/0029Vb8utew9xVJlpGneTR2j';
export const TIKTOK_PROFILE_URL = 'https://www.tiktok.com/@lessencedecerise';
export const INSTAGRAM_PROFILE_URL = 'https://www.instagram.com/lessencedecerise';

const MAX_BACKGROUND_IMAGES = 10;

@Component({
  selector: 'app-landing',
  templateUrl: './landing.component.html',
  styleUrls: ['./landing.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class LandingComponent implements OnInit {
  readonly whatsappChannelUrl = WHATSAPP_CHANNEL_URL;
  readonly tiktokUrl = TIKTOK_PROFILE_URL;
  readonly instagramUrl = INSTAGRAM_PROFILE_URL;

  backgroundImages: string[] = [];

  constructor(
    private readonly catalogService: CatalogService,
    private readonly cdr: ChangeDetectorRef
  ) {}

  ngOnInit(): void {
    this.catalogService.getProducts().subscribe({
      next: products => {
        this.backgroundImages = products
          .map(product => this.pickBackgroundImage(product))
          .filter((url): url is string => !!url)
          .slice(0, MAX_BACKGROUND_IMAGES);
        this.cdr.markForCheck();
      },
      error: () => {
        this.backgroundImages = [];
        this.cdr.markForCheck();
      }
    });
  }

  trackByIndex(index: number): number {
    return index;
  }

  private pickBackgroundImage(product: Product): string | undefined {
    const image = product.images?.find(img => img.isPrimary && img.url) ?? product.images?.find(img => img.url);
    if (!image) {
      return undefined;
    }
    const smallestVariant = image.variants?.length
      ? [...image.variants].sort((a, b) => a.width - b.width)[0]
      : undefined;
    return smallestVariant?.url || image.url;
  }
}
