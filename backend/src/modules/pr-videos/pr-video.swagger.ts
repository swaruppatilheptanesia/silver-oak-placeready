/**
 * @openapi
 * tags:
 *   - name: PlaceReady · Practice Videos
 *     description: General practice videos organised by Category → Sub-category.
 *
 * /api/pr/videos:
 *   get:
 *     tags: [PlaceReady · Practice Videos]
 *     summary: List videos (filter by category / sub-category / search / active)
 *     security: [{ bearerAuth: [] }]
 *     responses: { 200: { description: List } }
 *   post:
 *     tags: [PlaceReady · Practice Videos]
 *     summary: Add a video
 *     security: [{ bearerAuth: [] }]
 *     responses: { 201: { description: Created } }
 *
 * /api/pr/videos/{videoId}:
 *   put:
 *     tags: [PlaceReady · Practice Videos]
 *     summary: Update a video
 *     security: [{ bearerAuth: [] }]
 *     responses: { 200: { description: Updated } }
 *   delete:
 *     tags: [PlaceReady · Practice Videos]
 *     summary: Delete a video
 *     security: [{ bearerAuth: [] }]
 *     responses: { 200: { description: Deleted } }
 *
 * /api/pr/videos/categories:
 *   get:
 *     tags: [PlaceReady · Practice Videos]
 *     summary: List categories with sub-categories
 *     security: [{ bearerAuth: [] }]
 *     responses: { 200: { description: List } }
 *   post:
 *     tags: [PlaceReady · Practice Videos]
 *     summary: Create a category
 *     security: [{ bearerAuth: [] }]
 *     responses: { 201: { description: Created } }
 *
 * /api/pr/videos/subcategories:
 *   post:
 *     tags: [PlaceReady · Practice Videos]
 *     summary: Create a sub-category
 *     security: [{ bearerAuth: [] }]
 *     responses: { 201: { description: Created } }
 */
export {};
