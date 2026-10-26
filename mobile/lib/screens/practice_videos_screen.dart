import 'dart:async';
import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../core/auth.dart';
import '../core/pr_service.dart';
import '../core/video_launcher.dart';
import '../theme.dart';
import '../widgets/pr_widgets.dart';

/// Student practice-videos library (live, from the PlaceReady service).
/// Server-side search + Category/Sub-category dropdown filters + paged results.
class PracticeVideosScreen extends StatefulWidget {
  const PracticeVideosScreen({super.key});
  @override
  State<PracticeVideosScreen> createState() => _PracticeVideosScreenState();
}

class _PracticeVideosScreenState extends State<PracticeVideosScreen> {
  static const int _pageSize = 8;

  late final PrService _pr;
  final TextEditingController _searchCtrl = TextEditingController();
  Timer? _debounce;

  // Filters (null == "All").
  String? _categoryId;
  String? _subCategoryId;
  String _query = '';
  int _page = 1;

  bool _catsLoading = true;
  bool _loading = true;
  String? _error;
  List<PrVideoCategoryDto> _cats = const [];
  PrVideoPage? _pageData;

  @override
  void initState() {
    super.initState();
    _pr = PrService(context.read<AuthController>().prApi.dio);
    _bootstrap();
  }

  @override
  void dispose() {
    _debounce?.cancel();
    _searchCtrl.dispose();
    super.dispose();
  }

  Future<void> _bootstrap() async {
    try {
      final cats = await _pr.videoCategories();
      if (!mounted) return;
      setState(() {
        _cats = cats;
        _catsLoading = false;
      });
    } catch (_) {
      if (!mounted) return;
      setState(() => _catsLoading = false); // categories are optional; videos can still load
    }
    await _loadPage();
  }

  Future<void> _loadPage() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final data = await _pr.videosPaged(
        search: _query.trim().isEmpty ? null : _query.trim(),
        categoryId: _categoryId,
        subCategoryId: _subCategoryId,
        page: _page,
        limit: _pageSize,
      );
      if (!mounted) return;
      setState(() {
        _pageData = data;
        _loading = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _error = e is PrApiException ? e.message : 'Could not load videos.';
        _loading = false;
      });
    }
  }

  PrVideoCategoryDto? get _selectedCategory {
    for (final c in _cats) {
      if (c.id == _categoryId) return c;
    }
    return null;
  }

  void _onCategoryChanged(String? id) {
    setState(() {
      _categoryId = id;
      _subCategoryId = null; // subcategory list depends on the category
      _page = 1;
    });
    _loadPage();
  }

  void _onSubCategoryChanged(String? id) {
    setState(() {
      _subCategoryId = id;
      _page = 1;
    });
    _loadPage();
  }

  void _onSearchChanged(String v) {
    _debounce?.cancel();
    _debounce = Timer(const Duration(milliseconds: 350), () {
      setState(() {
        _query = v;
        _page = 1;
      });
      _loadPage();
    });
  }

  void _goToPage(int page) {
    setState(() => _page = page);
    _loadPage();
  }

  @override
  Widget build(BuildContext context) {
    final subcats = _selectedCategory?.subcategories ?? const <PrVideoSubCategoryDto>[];

    return Scaffold(
      appBar: AppBar(
        backgroundColor: PRColors.card,
        surfaceTintColor: Colors.transparent,
        elevation: 0,
        title: Text('Practice videos', style: PR.serif(18)),
        bottom: const PreferredSize(preferredSize: Size.fromHeight(1), child: Divider(height: 1, color: PRColors.border)),
      ),
      body: Column(
        children: [
          // ---- Filter bar (always visible, never hidden behind a loader) ----
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 16, 16, 8),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                TextField(
                  controller: _searchCtrl,
                  onChanged: _onSearchChanged,
                  textInputAction: TextInputAction.search,
                  decoration: InputDecoration(
                    prefixIcon: const Icon(Icons.search, size: 20, color: PRColors.muted),
                    suffixIcon: _searchCtrl.text.isEmpty
                        ? null
                        : IconButton(
                            icon: const Icon(Icons.close, size: 18, color: PRColors.muted),
                            onPressed: () {
                              _searchCtrl.clear();
                              _onSearchChanged('');
                            },
                          ),
                    hintText: 'Search videos, topics…',
                    isDense: true,
                    enabledBorder: OutlineInputBorder(
                      borderRadius: BorderRadius.circular(12),
                      borderSide: const BorderSide(color: PRColors.border, width: 1.5),
                    ),
                  ),
                ),
                const SizedBox(height: 10),
                Row(
                  children: [
                    Expanded(
                      child: _FilterDropdown<String?>(
                        label: 'Category',
                        value: _categoryId,
                        enabled: !_catsLoading,
                        items: [
                          const DropdownMenuItem<String?>(value: null, child: Text('All categories')),
                          for (final c in _cats)
                            DropdownMenuItem<String?>(value: c.id, child: Text(c.name, overflow: TextOverflow.ellipsis)),
                        ],
                        onChanged: _onCategoryChanged,
                      ),
                    ),
                    const SizedBox(width: 10),
                    Expanded(
                      child: _FilterDropdown<String?>(
                        label: 'Sub-category',
                        value: _subCategoryId,
                        // Only selectable once a category with subcategories is chosen.
                        enabled: _categoryId != null && subcats.isNotEmpty,
                        items: [
                          const DropdownMenuItem<String?>(value: null, child: Text('All')),
                          for (final s in subcats)
                            DropdownMenuItem<String?>(value: s.id, child: Text(s.name, overflow: TextOverflow.ellipsis)),
                        ],
                        onChanged: _onSubCategoryChanged,
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 10),
                if (_pageData != null && _error == null)
                  Text(
                    '${_pageData!.total} video${_pageData!.total == 1 ? '' : 's'}'
                    '${_pageData!.totalPages > 1 ? ' · page ${_pageData!.page} of ${_pageData!.totalPages}' : ''}',
                    style: const TextStyle(fontSize: 11.5, color: PRColors.muted),
                  ),
              ],
            ),
          ),
          const Divider(height: 1, color: PRColors.border),

          // ---- List area ----
          Expanded(
            child: _loading
                ? const Center(child: CircularProgressIndicator())
                : _error != null
                    ? _errorView(_error!)
                    : _listView(),
          ),

          // ---- Pagination bar ----
          if (_error == null && _pageData != null && _pageData!.totalPages > 1) _pager(_pageData!),
        ],
      ),
    );
  }

  Widget _listView() {
    final rows = _pageData?.items ?? const <PrVideoDto>[];
    if (rows.isEmpty) {
      return ListView(
        padding: const EdgeInsets.all(16),
        children: [
          Container(
            padding: const EdgeInsets.symmetric(vertical: 34, horizontal: 20),
            decoration: BoxDecoration(color: PRColors.card, border: Border.all(color: PRColors.border), borderRadius: BorderRadius.circular(14)),
            child: const Text(
              'No videos match these filters. Try a different category or clear the search.',
              textAlign: TextAlign.center,
              style: TextStyle(fontSize: 13, color: PRColors.muted, height: 1.5),
            ),
          ),
        ],
      );
    }
    return ListView.separated(
      padding: const EdgeInsets.all(16),
      itemCount: rows.length,
      separatorBuilder: (_, _) => const SizedBox(height: 10),
      itemBuilder: (_, i) => _row(rows[i]),
    );
  }

  Widget _pager(PrVideoPage p) {
    return Container(
      decoration: const BoxDecoration(
        color: PRColors.card,
        border: Border(top: BorderSide(color: PRColors.border)),
      ),
      padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
      child: SafeArea(
        top: false,
        child: Row(
          mainAxisAlignment: MainAxisAlignment.spaceBetween,
          children: [
            _pagerButton(
              icon: Icons.chevron_left_rounded,
              label: 'Prev',
              onTap: p.hasPrev && !_loading ? () => _goToPage(p.page - 1) : null,
            ),
            Text('Page ${p.page} of ${p.totalPages}',
                style: const TextStyle(fontSize: 12.5, fontWeight: FontWeight.w600, color: PRColors.foreground)),
            _pagerButton(
              icon: Icons.chevron_right_rounded,
              label: 'Next',
              trailingIcon: true,
              onTap: p.hasNext && !_loading ? () => _goToPage(p.page + 1) : null,
            ),
          ],
        ),
      ),
    );
  }

  Widget _pagerButton({required IconData icon, required String label, bool trailingIcon = false, VoidCallback? onTap}) {
    final on = onTap != null;
    final color = on ? PRColors.foreground : PRColors.muted;
    final children = <Widget>[
      if (!trailingIcon) Icon(icon, size: 20, color: color),
      Text(label, style: TextStyle(fontSize: 13, fontWeight: FontWeight.w600, color: color)),
      if (trailingIcon) Icon(icon, size: 20, color: color),
    ];
    return Opacity(
      opacity: on ? 1 : 0.45,
      child: GestureDetector(
        onTap: onTap,
        child: Container(
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 7),
          decoration: BoxDecoration(
            border: Border.all(color: PRColors.border),
            borderRadius: BorderRadius.circular(10),
          ),
          child: Row(mainAxisSize: MainAxisSize.min, children: children),
        ),
      ),
    );
  }

  Widget _errorView(String msg) => Center(
        child: Padding(
          padding: const EdgeInsets.all(32),
          child: Column(mainAxisSize: MainAxisSize.min, children: [
            Text(msg, textAlign: TextAlign.center, style: const TextStyle(fontSize: 13, color: PRColors.muted)),
            const SizedBox(height: 12),
            TextButton(onPressed: _loadPage, child: const Text('Retry')),
          ]),
        ),
      );

  Widget _row(PrVideoDto v) {
    final meta = [v.categoryName, v.subCategoryName, v.source, v.duration].where((s) => s != null && s.isNotEmpty).join(' · ');
    return PRCard(
      radius: 14,
      onTap: () {
        _pr.recordVideoView(v.id);
        openVideo(context, v.url);
      },
      child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Container(width: 52, height: 44, alignment: Alignment.center, decoration: BoxDecoration(color: PRColors.accent, borderRadius: BorderRadius.circular(10)), child: const Icon(Icons.play_arrow_rounded, color: PRColors.accentFg)),
        const SizedBox(width: 12),
        Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text(v.title, style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w600, color: PRColors.foreground)),
          const SizedBox(height: 3),
          if (meta.isNotEmpty) Text(meta, style: const TextStyle(fontSize: 11, color: PRColors.muted)),
          if (v.note != null && v.note!.isNotEmpty) ...[
            const SizedBox(height: 4),
            Text(v.note!, style: const TextStyle(fontSize: 11.5, color: PRColors.muted, height: 1.4)),
          ],
        ])),
      ]),
    );
  }
}

/// A compact labelled dropdown styled to match the outlined filter inputs.
class _FilterDropdown<T> extends StatelessWidget {
  const _FilterDropdown({
    required this.label,
    required this.value,
    required this.items,
    required this.onChanged,
    this.enabled = true,
  });

  final String label;
  final T value;
  final List<DropdownMenuItem<T>> items;
  final ValueChanged<T?> onChanged;
  final bool enabled;

  @override
  Widget build(BuildContext context) {
    return Opacity(
      opacity: enabled ? 1 : 0.5,
      child: DropdownButtonFormField<T>(
        // Controlled value (reflects programmatic resets, e.g. clearing sub-category
        // when the category changes); `initialValue` would not update on rebuild.
        // ignore: deprecated_member_use
        value: value,
        isExpanded: true,
        isDense: true,
        icon: const Icon(Icons.expand_more_rounded, size: 20, color: PRColors.muted),
        style: const TextStyle(fontSize: 12.5, fontWeight: FontWeight.w600, color: PRColors.foreground),
        decoration: InputDecoration(
          labelText: label,
          labelStyle: const TextStyle(fontSize: 12, color: PRColors.muted),
          isDense: true,
          contentPadding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
          enabledBorder: OutlineInputBorder(
            borderRadius: BorderRadius.circular(12),
            borderSide: const BorderSide(color: PRColors.border, width: 1.5),
          ),
          border: OutlineInputBorder(
            borderRadius: BorderRadius.circular(12),
            borderSide: const BorderSide(color: PRColors.border, width: 1.5),
          ),
        ),
        items: items,
        onChanged: enabled ? onChanged : null,
      ),
    );
  }
}
