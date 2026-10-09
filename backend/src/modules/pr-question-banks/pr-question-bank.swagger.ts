/**
 * @openapi
 * tags:
 *   - name: PlaceReady · Question Banks
 *     description: Question banks, questions, bulk import, and the read-only question-type catalog.
 *
 * /api/pr/question-types:
 *   get:
 *     tags: [PlaceReady · Question Banks]
 *     summary: Read the fixed question-type catalog
 *     security: [{ bearerAuth: [] }]
 *     responses: { 200: { description: Catalog list } }
 *
 * /api/pr/question-banks:
 *   get:
 *     tags: [PlaceReady · Question Banks]
 *     summary: List question banks (filter by test_type_id / search)
 *     security: [{ bearerAuth: [] }]
 *     responses: { 200: { description: List } }
 *   post:
 *     tags: [PlaceReady · Question Banks]
 *     summary: Create a question bank
 *     security: [{ bearerAuth: [] }]
 *     responses: { 201: { description: Created } }
 *
 * /api/pr/question-banks/{id}:
 *   get:
 *     tags: [PlaceReady · Question Banks]
 *     summary: Get a bank with its questions
 *     security: [{ bearerAuth: [] }]
 *     responses: { 200: { description: Bank } }
 *   put:
 *     tags: [PlaceReady · Question Banks]
 *     summary: Update a bank
 *     security: [{ bearerAuth: [] }]
 *     responses: { 200: { description: Updated } }
 *   delete:
 *     tags: [PlaceReady · Question Banks]
 *     summary: Delete a bank (cascades questions)
 *     security: [{ bearerAuth: [] }]
 *     responses: { 200: { description: Deleted } }
 *
 * /api/pr/question-banks/{id}/questions:
 *   get:
 *     tags: [PlaceReady · Question Banks]
 *     summary: List a bank's questions
 *     security: [{ bearerAuth: [] }]
 *     responses: { 200: { description: List } }
 *   post:
 *     tags: [PlaceReady · Question Banks]
 *     summary: Add a question
 *     security: [{ bearerAuth: [] }]
 *     responses: { 201: { description: Created } }
 *
 * /api/pr/question-banks/{id}/bulk-import:
 *   post:
 *     tags: [PlaceReady · Question Banks]
 *     summary: Bulk-import questions (validated rows)
 *     security: [{ bearerAuth: [] }]
 *     responses: { 201: { description: Created count } }
 *
 * /api/pr/questions/{questionId}:
 *   put:
 *     tags: [PlaceReady · Question Banks]
 *     summary: Update a question
 *     security: [{ bearerAuth: [] }]
 *     responses: { 200: { description: Updated } }
 *   delete:
 *     tags: [PlaceReady · Question Banks]
 *     summary: Delete a question
 *     security: [{ bearerAuth: [] }]
 *     responses: { 200: { description: Deleted } }
 */
export {};
