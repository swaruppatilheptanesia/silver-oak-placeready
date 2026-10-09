/**
 * @openapi
 * tags:
 *   - name: PlaceReady · Test Types
 *     description: Configurable assessment categories (Aptitude, Technical, English, custom).
 *
 * /api/pr/test-types:
 *   get:
 *     tags: [PlaceReady · Test Types]
 *     summary: List test types (seeds standard types on first access)
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - in: query
 *         name: active
 *         schema: { type: string, enum: [true, false] }
 *       - in: query
 *         name: search
 *         schema: { type: string }
 *     responses:
 *       200: { description: List of test types }
 *   post:
 *     tags: [PlaceReady · Test Types]
 *     summary: Create a custom test type
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       201: { description: Created }
 *       409: { description: Name already exists }
 *
 * /api/pr/test-types/{id}:
 *   put:
 *     tags: [PlaceReady · Test Types]
 *     summary: Update a test type
 *     security: [{ bearerAuth: [] }]
 *     responses: { 200: { description: Updated } }
 *   delete:
 *     tags: [PlaceReady · Test Types]
 *     summary: Delete a test type (blocked if used by a question bank)
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200: { description: Deleted }
 *       409: { description: In use by question banks }
 *
 * /api/pr/test-types/{id}/active:
 *   patch:
 *     tags: [PlaceReady · Test Types]
 *     summary: Activate / deactivate a test type
 *     security: [{ bearerAuth: [] }]
 *     responses: { 200: { description: Updated } }
 */
export {};
