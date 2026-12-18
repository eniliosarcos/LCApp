import { ComponentFixture, TestBed } from '@angular/core/testing';
import { RouterTestingModule } from '@angular/router/testing';
import { LandingComponent, TIKTOK_PROFILE_URL, WHATSAPP_CHANNEL_URL } from './landing.component';

describe('LandingComponent', () => {
  let fixture: ComponentFixture<LandingComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      declarations: [LandingComponent],
      imports: [RouterTestingModule]
    }).compileComponents();

    fixture = TestBed.createComponent(LandingComponent);
    fixture.detectChanges();
  });

  it('muestra la marca, el tagline y la ubicación', () => {
    const text = fixture.nativeElement.textContent;
    expect(text).toContain("L'Essence de Cerise");
    expect(text).toContain('Descubre nuestra colección exclusiva');
    expect(text).toContain('Somos una tienda online ubicada en Maracaibo ❤️');
  });

  it('muestra los 3 accesos: canal de WhatsApp, TikTok y catálogo', () => {
    const links: HTMLAnchorElement[] = Array.from(fixture.nativeElement.querySelectorAll('a.landing__button'));
    expect(links.length).toBe(3);
    expect(links.map(link => link.textContent?.trim())).toEqual(['Canal de WhatsApp', 'TikTok', 'Catálogo']);
  });

  it('abre el canal de WhatsApp y TikTok en una pestaña nueva con los links configurados', () => {
    const links: HTMLAnchorElement[] = Array.from(fixture.nativeElement.querySelectorAll('a.landing__button'));
    const [whatsapp, tiktok] = links;
    expect(whatsapp.getAttribute('href')).toBe(WHATSAPP_CHANNEL_URL);
    expect(tiktok.getAttribute('href')).toBe(TIKTOK_PROFILE_URL);
    expect(whatsapp.getAttribute('target')).toBe('_blank');
    expect(tiktok.getAttribute('target')).toBe('_blank');
    expect(whatsapp.getAttribute('rel')).toBe('noopener noreferrer');
    expect(tiktok.getAttribute('rel')).toBe('noopener noreferrer');
  });

  it('el botón Catálogo navega a /catalog', () => {
    const links: HTMLAnchorElement[] = Array.from(fixture.nativeElement.querySelectorAll('a.landing__button'));
    const catalog = links[2];
    expect(catalog.getAttribute('href')).toBe('/catalog');
  });
});
