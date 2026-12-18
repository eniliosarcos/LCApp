import { TestBed } from '@angular/core/testing';
import { HttpClientTestingModule, HttpTestingController } from '@angular/common/http/testing';
import { CatalogService } from './catalog.service';
import { environment } from '../../../environments/environment';

describe('CatalogService', () => {
  let service: CatalogService;
  let http: HttpTestingController;
  const api = environment.apiUrl;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [HttpClientTestingModule],
      providers: [CatalogService]
    });
    service = TestBed.inject(CatalogService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    http.verify();
  });

  it('cachea getProducts entre llamadas', () => {
    let first: unknown;
    let second: unknown;
    service.getProducts().subscribe(products => { first = products; });
    http.expectOne(`${api}/products`).flush([{ id: 'p1' }]);

    service.getProducts().subscribe(products => { second = products; });
    http.expectNone(`${api}/products`);

    expect(first).toEqual([{ id: 'p1' }]);
    expect(second).toEqual([{ id: 'p1' }]);
  });

  it('cachea getCategories entre llamadas', () => {
    service.getCategories().subscribe();
    http.expectOne(`${api}/categories`).flush([{ id: 'c1' }]);

    service.getCategories().subscribe();
    http.expectNone(`${api}/categories`);
  });

  it('invalida el cache de productos tras crear, actualizar o borrar', () => {
    service.getProducts().subscribe();
    http.expectOne(`${api}/products`).flush([]);

    service.createProduct({ name: 'Nuevo', categoryId: 'c1', price: 10 }).subscribe();
    http.expectOne(`${api}/products`).flush({ id: 'p2' });

    service.getProducts().subscribe();
    http.expectOne(`${api}/products`).flush([]);

    service.updateProduct('p2', { name: 'Editado' }).subscribe();
    http.expectOne(`${api}/products/p2`).flush({ id: 'p2' });

    service.getProducts().subscribe();
    http.expectOne(`${api}/products`).flush([]);

    service.deleteProduct('p2').subscribe();
    http.expectOne(`${api}/products/p2`).flush(null);

    service.getProducts().subscribe();
    http.expectOne(`${api}/products`).flush([]);
  });

  it('invalida el cache de categorías al crear o actualizar', () => {
    service.getCategories().subscribe();
    http.expectOne(`${api}/categories`).flush([]);

    service.createCategory({ name: 'Nueva' }).subscribe();
    http.expectOne(`${api}/categories`).flush({ id: 'c2' });

    service.getCategories().subscribe();
    http.expectOne(`${api}/categories`).flush([]);

    service.updateCategory('c2', { name: 'Editada' }).subscribe();
    http.expectOne(`${api}/categories/c2`).flush({ id: 'c2' });

    service.getCategories().subscribe();
    http.expectOne(`${api}/categories`).flush([]);
  });

  it('reintenta getProducts si la primera llamada falla', () => {
    let error: Error | undefined;
    service.getProducts().subscribe({ error: err => { error = err; } });
    http.expectOne(`${api}/products`).flush({ error: 'boom' }, { status: 500, statusText: 'Server Error' });
    expect(error?.message).toBe('boom');

    let data: unknown;
    service.getProducts().subscribe(products => { data = products; });
    http.expectOne(`${api}/products`).flush([{ id: 'p3' }]);
    expect(data).toEqual([{ id: 'p3' }]);
  });
});
