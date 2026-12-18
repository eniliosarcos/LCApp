import { ComponentFixture, TestBed } from '@angular/core/testing';
import { RouterTestingModule } from '@angular/router/testing';
import { of, throwError } from 'rxjs';
import { Product, ProductImage } from '../../../core/models/product.model';
import { CatalogService } from '../../../core/services/catalog.service';
import { LandingComponent } from './landing.component';

const baseProduct: Product = {
  id: 'p1',
  categoryId: 'c1',
  name: 'Rosa',
  slug: 'rosa',
  description: 'Rosa roja',
  price: 100,
  stock: 10,
  sku: 'ROSA-1',
  images: [],
  tags: [],
  isActive: true,
  createdAt: '2026-01-01T00:00:00.000Z'
};

const image = (overrides: Partial<ProductImage> = {}): ProductImage => ({
  id: 'i1',
  url: 'primary.jpg',
  alt: 'foto',
  isPrimary: true,
  order: 0,
  ...overrides
});

describe('LandingComponent', () => {
  let fixture: ComponentFixture<LandingComponent>;
  let component: LandingComponent;
  let catalogService: jasmine.SpyObj<CatalogService>;

  const createComponent = () => {
    fixture = TestBed.createComponent(LandingComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  };

  beforeEach(async () => {
    catalogService = jasmine.createSpyObj('CatalogService', ['getProducts']);
    catalogService.getProducts.and.returnValue(of([]));

    await TestBed.configureTestingModule({
      declarations: [LandingComponent],
      imports: [RouterTestingModule],
      providers: [{ provide: CatalogService, useValue: catalogService }]
    }).compileComponents();

    createComponent();
  });

  it('usa el logo2 sin título incrustado como avatar y muestra el título visible afuera', () => {
    const logo: HTMLImageElement = fixture.nativeElement.querySelector('.landing__avatar img');
    expect(logo).toBeTruthy();
    expect(logo.getAttribute('src')).toBe('assets/images/logo2.webp');
    expect(logo.getAttribute('alt')).toBe("L'Essence de Cerise");
    const title: HTMLElement = fixture.nativeElement.querySelector('h1.landing__title');
    expect(title?.textContent).toBe("L'Essence de Cerise");
    expect(fixture.nativeElement.querySelector('.landing__sr-only')).toBeNull();
  });

  it('muestra la marca, el tagline y la ubicación', () => {
    const text = fixture.nativeElement.textContent;
    expect(text).toContain("L'Essence de Cerise");
    expect(text).toContain('Descubre nuestra colección exclusiva');
    expect(text).toContain('Somos una tienda online ubicada en Maracaibo ❤️');
  });

  it('muestra los 4 accesos: canal de WhatsApp, TikTok, Instagram y catálogo', () => {
    const links: HTMLAnchorElement[] = Array.from(fixture.nativeElement.querySelectorAll('a.landing__button'));
    expect(links.length).toBe(4);
    expect(links.map(link => link.textContent?.trim())).toEqual(['Canal de WhatsApp', 'TikTok', 'Instagram', 'Catálogo']);
  });

  it('abre los canales sociales en una pestaña nueva con los links reales', () => {
    const links: HTMLAnchorElement[] = Array.from(fixture.nativeElement.querySelectorAll('a.landing__button'));
    const [whatsapp, tiktok, instagram] = links;
    expect(whatsapp.getAttribute('href')).toBe('https://whatsapp.com/channel/0029Vb8utew9xVJlpGneTR2j');
    expect(tiktok.getAttribute('href')).toBe('https://www.tiktok.com/@lessencedecerise');
    expect(instagram.getAttribute('href')).toBe('https://www.instagram.com/lessencedecerise');
    for (const link of [whatsapp, tiktok, instagram]) {
      expect(link.getAttribute('target')).toBe('_blank');
      expect(link.getAttribute('rel')).toBe('noopener noreferrer');
    }
  });

  it('el botón Catálogo navega a /catalog', () => {
    const links: HTMLAnchorElement[] = Array.from(fixture.nativeElement.querySelectorAll('a.landing__button'));
    const catalog = links[3];
    expect(catalog.getAttribute('href')).toBe('/catalog');
  });

  it('usa las imágenes de productos como fondo decorativo con la variante más chica', () => {
    catalogService.getProducts.and.returnValue(of([
      {
        ...baseProduct,
        id: 'p1',
        images: [image({ url: 'primary.jpg', variants: [{ width: 800, url: 'variante-800.webp' }, { width: 400, url: 'variante-400.webp' }] })]
      },
      { ...baseProduct, id: 'p2', images: [] },
      { ...baseProduct, id: 'p3', images: [image({ id: 'i3', url: 'plana.jpg' })] }
    ]));
    createComponent();

    expect(component.backgroundImages).toEqual(['variante-400.webp', 'plana.jpg']);
    const imgs: HTMLImageElement[] = Array.from(fixture.nativeElement.querySelectorAll('.landing__mosaic img'));
    expect(imgs.length).toBe(2);
    expect(imgs.map(img => img.getAttribute('src'))).toEqual(['variante-400.webp', 'plana.jpg']);
    expect(fixture.nativeElement.querySelector('.landing__backdrop').getAttribute('aria-hidden')).toBe('true');
  });

  it('limita el fondo a 10 imágenes', () => {
    const products = Array.from({ length: 12 }, (_value, index) => ({
      ...baseProduct,
      id: `p${index}`,
      images: [image({ id: `i${index}`, url: `foto-${index}.jpg` })]
    }));
    catalogService.getProducts.and.returnValue(of(products));
    createComponent();

    expect(component.backgroundImages.length).toBe(10);
  });

  it('deja el fondo con el fallback (sin imágenes) si falla la carga de productos', () => {
    catalogService.getProducts.and.returnValue(throwError(() => new Error('boom')));
    createComponent();

    expect(component.backgroundImages).toEqual([]);
    expect(fixture.nativeElement.querySelector('.landing__mosaic')).toBeNull();
  });
});
