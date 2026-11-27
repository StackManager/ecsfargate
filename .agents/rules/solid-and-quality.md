# Reglas SOLID, Modularidad y Calidad de Código

1. **Single Responsibility (S):**
   - Cada módulo, clase o componente tiene una única razón para cambiar.
   - En `apps/api` y `apps/audit-service`: controladores (`presentation`) no contienen SQL ni lógica de negocio; `application` solo usa `@Injectable()`/`@Inject(...)` y puertos de dominio, sin importar HTTP/Express ni `pg`.
   - En `apps/web`: componentes de UI no hacen `fetch` directo; usan hooks y la capa `services/`.
2. **Open/Closed (O) & Liskov (L):**
   - Nuevos entornos o adaptadores se añaden extendiendo configuraciones o implementando interfaces existentes.
   - `InMemoryTaskRepository` y `PostgresTaskRepository` deben cumplir idénticas postcondiciones (`null` cuando no existe el registro, tipos consistentes).
3. **Interface Segregation (I) & Dependency Inversion (D):**
   - Prefiere interfaces pequeñas (`ReadinessProbe`, `TaskRepository`, `IDatabaseConstruct`).
   - Pasa dependencias por constructor o propiedades (`props`) para facilitar unit tests rápidos sin infraestructura externa.
4. **Calidad Verificable:**
   - Todo código nuevo debe incluir pruebas unitarias/integración claras y entendibles.
   - Usa validación de esquemas con Zod en fronteras de entrada (HTTP y variables de entorno).
   - Mantén funciones cortas, con retornos tempranos y comentarios enfocados en el _porqué_, no en repetir el _qué_.
