import 'dart:async';

import 'package:flutter/foundation.dart' show kIsWeb;
import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../core/auth.dart';
import '../core/pr_service.dart';
import '../core/video_launcher.dart';
import '../core/web_link.dart';
import '../theme.dart';
import '../widgets/shell.dart';
import '../widgets/ui.dart';
import 'assessment_player_screen.dart';
import 'mock_interview_screen.dart';
import 'mock_review_screen.dart';

/// Student Practice tab — self-serve and readiness-neutral. Three segments:
/// **Tests** (practice tests by category + the student's practice history), **Interviews** (AI interview
/// placeholder + published video mock interviews → record / review) and **Videos** (search, category /
/// sub-category filters, paged library). Merges the old practice hub, videos screen and Today's mock list.
class PracticeScreen extends StatefulWidget {
  const PracticeScreen({super.key});
  @override
  State<PracticeScreen> createState() => _PracticeScreenState();
}

class _PracticeScreenState extends State<PracticeScreen> {
  late final PrService _pr;
  ValueNotifier<int>? _segNotifier;
  int _seg = 0;

  // Tests + interviews
  bool _loading = true;
  String? _error;
  List<PracticeTestDto> _tests = const [];
  List<PracticeAttemptDto> _history = const [];
  List<MockInterviewDto> _interviews = const [];

  // Videos (loaded the first time the segment opens)
  static const int _pageSize = 8;
  final TextEditingController _searchCtrl = TextEditingController();
  Timer? _debounce;
  bool _videosStarted = false;
  bool _vLoading = true;
  String? _vError;
  List<PrVideoCategoryDto> _cats = const [];
  List<PrVideoCompanyDto> _companies = const [];
  PrVideoPage? _vPage;
  String? _categoryId;
  String? _subCategoryId;
  String? _companyId;
  String _query = '';
  int _page = 1;

  @override
  void initState() {
    super.initState();
    _pr = PrService(context.read<AuthController>().prApi.dio);
    _load();
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    final n = ShellScope.maybeOf(context)?.practiceSegment;
    if (n != _segNotifier) {
      _segNotifier?.removeListener(_onShellSegment);
      _segNotifier = n?..addListener(_onShellSegment);
      if (n != null) _setSeg(n.value, notify: false);
    }
  }

  @override
  void dispose() {
    _segNotifier?.removeListener(_onShellSegment);
    _debounce?.cancel();
    _searchCtrl.dispose();
    super.dispose();
  }

  void _onShellSegment() => _setSeg(_segNotifier!.value, notify: false);

  void _setSeg(int i, {bool notify = true}) {
    if (!mounted) return;
    setState(() => _seg = i);
    if (notify && _segNotifier != null && _segNotifier!.value != i) _segNotifier!.value = i;
    if (i == 2 && !_videosStarted) {
      _videosStarted = true;
      _bootstrapVideos();
    }
  }

  Future<void> _load() async {
    setState(() => _error = null);
    try {
      final tests = await _pr.practiceAssessments();
      // History and mock interviews are best-effort extras — a failure shouldn't blank the tab.
      List<PracticeAttemptDto> history = const [];
      List<MockInterviewDto> interviews = const [];
      await Future.wait([
        _pr.myPracticeHistory().then((v) => history = v).catchError((_) => history),
        _pr.mockInterviews().then((v) => interviews = v).catchError((_) => interviews),
      ]);
      if (!mounted) return;
      setState(() {
        _tests = tests;
        _history = history;
        _interviews = interviews.where((i) => i.type == 'practice').toList(); // SR 54: communication tests live on their drive
        _loading = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _error = e is PrApiException ? e.message : 'Could not load practice.';
        _loading = false;
      });
    }
  }

  // ---- Videos ----

  Future<void> _bootstrapVideos() async {
    // Categories and companies are optional filters; videos still load if either fails.
    await Future.wait([
      _pr.videoCategories().then((cats) {
        if (mounted) setState(() => _cats = cats);
      }).catchError((_) {}),
      _pr.videoCompanies().then((companies) {
        if (mounted) setState(() => _companies = companies);
      }).catchError((_) {}),
    ]);
    await _loadVideos();
  }

  Future<void> _loadVideos() async {
    setState(() {
      _vLoading = true;
      _vError = null;
    });
    try {
      final data = await _pr.videosPaged(
        search: _query.trim().isEmpty ? null : _query.trim(),
        categoryId: _categoryId,
        subCategoryId: _subCategoryId,
        companyId: _companyId,
        page: _page,
        limit: _pageSize,
      );
      if (!mounted) return;
      setState(() {
        _vPage = data;
        _vLoading = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _vError = e is PrApiException ? e.message : 'Could not load videos.';
        _vLoading = false;
      });
    }
  }

  PrVideoCategoryDto? get _selectedCategory {
    for (final c in _cats) {
      if (c.id == _categoryId) return c;
    }
    return null;
  }

  void _onCategory(String? id) {
    setState(() {
      _categoryId = id;
      _subCategoryId = null; // sub-categories depend on the category
      _page = 1;
    });
    _loadVideos();
  }

  void _onSubCategory(String? id) {
    setState(() {
      _subCategoryId = id;
      _page = 1;
    });
    _loadVideos();
  }

  void _onCompany(String? id) {
    setState(() {
      _companyId = id;
      _page = 1;
    });
    _loadVideos();
  }

  void _onSearch(String v) {
    setState(() {}); // toggles the clear button
    _debounce?.cancel();
    _debounce = Timer(const Duration(milliseconds: 350), () {
      setState(() {
        _query = v;
        _page = 1;
      });
      _loadVideos();
    });
  }

  void _goToPage(int p) {
    setState(() => _page = p);
    _loadVideos();
  }

  Future<void> _refresh() => _seg == 2 ? _loadVideos() : _load();

  @override
  Widget build(BuildContext context) {
    final pr = context.pr;
    final top = MediaQuery.paddingOf(context).top;
    return RefreshIndicator(
      onRefresh: _refresh,
      edgeOffset: top,
      child: ListView(
        padding: EdgeInsets.fromLTRB(0, top, 0, kTabClearance),
        physics: const AlwaysScrollableScrollPhysics(),
        children: [
          const TabHeader('Practice'),
          Padding(
            padding: const EdgeInsets.fromLTRB(20, 8, 20, 0),
            child: Row(children: [
              Icon(Icons.shield_outlined, size: 16, color: pr.priText),
              const SizedBox(width: 8),
              Expanded(child: Text('Unlimited attempts · never affects readiness', style: TextStyle(fontSize: 14, color: pr.ink2))),
            ]),
          ),
          Padding(
            padding: const EdgeInsets.fromLTRB(20, 16, 20, 0),
            child: SegmentedTabs(
              items: const [SegItem('Tests'), SegItem('Interviews'), SegItem('Videos')],
              index: _seg,
              onChanged: _setSeg,
            ),
          ),
          ...switch (_seg) {
            0 => _testsSegment(),
            1 => _interviewsSegment(),
            _ => _videosSegment(),
          },
        ],
      ),
    );
  }

  Widget _errorState() => EmptyState(icon: Icons.cloud_off_rounded, tone: PrTone.red, title: 'Couldn’t load practice', body: _error, actionLabel: 'Retry', onAction: () {
        setState(() => _loading = true);
        _load();
      });

  // ---- Tests ----

  List<Widget> _testsSegment() {
    if (_loading) return const [SkeletonList(height: 108)];
    if (_error != null) return [_errorState()];
    final groups = <String, List<PracticeTestDto>>{};
    for (final t in _tests) {
      groups.putIfAbsent(t.category, () => []).add(t);
    }
    final cats = groups.keys.toList();
    return [
      if (groups.isEmpty)
        const EmptyState(icon: Icons.quiz_outlined, title: 'No practice tests yet', body: 'Check back once your coordinator adds some.')
      else
        for (var ci = 0; ci < cats.length; ci++) ...[
          SectionHeader(cats[ci], padding: EdgeInsets.fromLTRB(20, ci == 0 ? 20 : 24, 20, 10)),
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 16),
            child: Column(children: [
              for (var i = 0; i < groups[cats[ci]]!.length; i++) ...[
                if (i > 0) const SizedBox(height: 12),
                FadeUp(
                  delay: Duration(milliseconds: 40 * (i < 5 ? i : 5)),
                  child: _TestCard(
                    test: groups[cats[ci]]![i],
                    tone: _catTone(cats[ci], ci),
                    icon: _catIcon(cats[ci]),
                    attempts: _history.where((a) => a.assessmentId == groups[cats[ci]]![i].id).toList(),
                    onTap: () => _openTest(groups[cats[ci]]![i]),
                  ),
                ),
              ],
            ]),
          ),
        ],
      ..._historySection(),
    ];
  }

  Future<void> _openTest(PracticeTestDto t) async {
    // SR 17 — coding / SQL practice tests are taken in the web app; the phone only links there.
    if (t.webOnly && !kIsWeb) {
      openStudentWeb(context, t.webUrl);
      return;
    }
    await Navigator.push(context, MaterialPageRoute(builder: (_) => AssessmentPlayerScreen(assessmentId: t.id, title: t.name)));
    _load(); // refresh best / attempts after a run
  }

  List<Widget> _historySection() {
    final pr = context.pr;
    if (_history.isEmpty) {
      return [
        const SectionHeader('Your practice history'),
        Padding(
          padding: const EdgeInsets.symmetric(horizontal: 16),
          child: PrCard(
            shadow: false,
            child: Text("You haven't taken any practice tests yet. Pick one above to start.",
                style: TextStyle(fontSize: 14, color: pr.ink2, height: 1.45)),
          ),
        ),
      ];
    }
    final agg = <String, List<int>>{};
    for (final a in _history) {
      agg.putIfAbsent(a.category, () => []).add(a.pct);
    }
    return [
      const SectionHeader('Your practice history'),
      SizedBox(
        height: 74,
        child: ListView(
          scrollDirection: Axis.horizontal,
          padding: const EdgeInsets.symmetric(horizontal: 16),
          children: [
            for (final e in agg.entries) ...[
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
                decoration: BoxDecoration(color: pr.surface, border: Border.all(color: pr.line), borderRadius: BorderRadius.circular(PR.radius)),
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, mainAxisAlignment: MainAxisAlignment.center, children: [
                  Text(e.key, style: TextStyle(fontSize: 13.5, fontWeight: FontWeight.w600, color: pr.ink)),
                  const SizedBox(height: 3),
                  Text(
                    '${e.value.length} attempt${e.value.length == 1 ? '' : 's'} · best ${e.value.reduce((a, b) => a > b ? a : b)}% · '
                    'avg ${(e.value.reduce((a, b) => a + b) / e.value.length).round()}%',
                    style: TextStyle(fontSize: 12.5, color: pr.ink3),
                  ),
                ]),
              ),
              const SizedBox(width: 10),
            ],
          ],
        ),
      ),
      const SizedBox(height: 12),
      ListGroup(children: [
        for (final a in _history.take(12))
          ListRow(
            title: a.name,
            subtitle: '${a.category}${a.submittedAt != null ? ' · ${_fmtDate(a.submittedAt!)}' : ''}',
            chevron: false,
            trailing: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.end, children: [
              Text('${a.pct}%', style: PR.mono(15, color: pr.ink)),
              if (a.band != null) ...[
                const SizedBox(height: 2),
                Text(a.band!, style: TextStyle(fontSize: 11.5, fontWeight: FontWeight.w600, color: pr.band(a.pct).text)),
              ],
            ]),
          ),
      ]),
    ];
  }

  static PrTone _catTone(String cat, int i) {
    final l = cat.toLowerCase();
    if (l.contains('aptitude')) return PrTone.pri;
    if (l.contains('tech') || l.contains('cod')) return PrTone.blue;
    if (l.contains('psych')) return PrTone.amber;
    return const [PrTone.pri, PrTone.blue, PrTone.amber, PrTone.red][i % 4];
  }

  static IconData _catIcon(String cat) {
    final l = cat.toLowerCase();
    if (l.contains('aptitude')) return Icons.calculate_outlined;
    if (l.contains('tech') || l.contains('cod')) return Icons.code_rounded;
    if (l.contains('psych')) return Icons.explore_outlined;
    if (l.contains('comm') || l.contains('english') || l.contains('verbal')) return Icons.forum_outlined;
    return Icons.quiz_outlined;
  }

  static String _fmtDate(String iso) {
    final t = DateTime.tryParse(iso);
    if (t == null) return '';
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    return '${t.day} ${months[t.month - 1]}';
  }

  // ---- Interviews ----

  List<Widget> _interviewsSegment() {
    if (_loading) return const [SkeletonList(height: 120)];
    if (_error != null) return [_errorState()];
    return [
      const Padding(padding: EdgeInsets.fromLTRB(16, 16, 16, 0), child: FadeUp(child: _AiInterviewCard())),
      const SectionHeader('Video mock interviews'),
      if (_interviews.isEmpty)
        const EmptyState(icon: Icons.videocam_outlined, title: 'No mock interviews yet', body: 'Check back once your coordinator publishes one.')
      else ...[
        Padding(
          padding: const EdgeInsets.fromLTRB(20, 0, 20, 12),
          child: Text('Answer every question in one video, then your coordinator watches it and scores it.',
              style: TextStyle(fontSize: 14, color: context.pr.ink2, height: 1.4)),
        ),
        ListGroup(children: [for (final it in _interviews) _interviewRow(it)]),
      ],
    ];
  }

  Widget _interviewRow(MockInterviewDto it) {
    final (label, tone) = switch (it.sessionStatus) {
      'reviewed' => ('Reviewed', PrTone.pri),
      'submitted' => ('Submitted', PrTone.blue),
      'in_progress' => ('In progress', PrTone.amber),
      _ => ('New', PrTone.neutral),
    };
    final review = it.sessionId != null && (it.sessionStatus == 'submitted' || it.sessionStatus == 'reviewed');
    return ListRow(
      leading: const IconBadge(Icons.videocam_outlined, tone: PrTone.red, size: 40),
      title: it.name,
      subtitle: '${it.questionCount} question${it.questionCount == 1 ? '' : 's'} · one video · ~${(it.timeLimitSec / 60).round()} min per answer',
      trailing: StatusChip(label, tone: tone, dense: true),
      onTap: () async {
        await Navigator.push(
          context,
          MaterialPageRoute(
            builder: (_) => review
                ? MockReviewScreen(sessionId: it.sessionId!, interviewName: it.name)
                : MockInterviewScreen(interviewId: it.id, interviewName: it.name),
          ),
        );
        _load();
      },
    );
  }

  // ---- Videos ----

  List<Widget> _videosSegment() {
    final pr = context.pr;
    final subcats = _selectedCategory?.subcategories ?? const <PrVideoSubCategoryDto>[];
    final p = _vPage;
    final rows = p?.items ?? const <PrVideoDto>[];
    return [
      Padding(
        padding: const EdgeInsets.fromLTRB(16, 16, 16, 0),
        child: TextField(
          controller: _searchCtrl,
          onChanged: _onSearch,
          textInputAction: TextInputAction.search,
          decoration: InputDecoration(
            prefixIcon: Icon(Icons.search_rounded, size: 20, color: pr.ink3),
            suffixIcon: _searchCtrl.text.isEmpty
                ? null
                : IconButton(
                    tooltip: 'Clear search',
                    icon: Icon(Icons.close_rounded, size: 18, color: pr.ink3),
                    onPressed: () {
                      _searchCtrl.clear();
                      _onSearch('');
                    },
                  ),
            hintText: 'Search videos, topics…',
          ),
        ),
      ),
      if (_cats.isNotEmpty)
        _ChipRow(
          padding: const EdgeInsets.fromLTRB(16, 12, 16, 0),
          items: [(null, 'All'), for (final c in _cats) (c.id, c.name)],
          selected: _categoryId,
          onSelect: _onCategory,
        ),
      if (_categoryId != null && subcats.isNotEmpty)
        _ChipRow(
          padding: const EdgeInsets.fromLTRB(16, 8, 16, 0),
          small: true,
          items: [(null, 'All'), for (final s in subcats) (s.id, s.name)],
          selected: _subCategoryId,
          onSelect: _onSubCategory,
        ),
      // SR 46: group by company, shown only once the TPO has added companies.
      if (_companies.isNotEmpty)
        _ChipRow(
          padding: const EdgeInsets.fromLTRB(16, 8, 16, 0),
          small: true,
          items: [(null, 'All companies'), for (final c in _companies) (c.id, c.name)],
          selected: _companyId,
          onSelect: _onCompany,
        ),
      if (p != null && _vError == null && !_vLoading)
        Padding(
          padding: const EdgeInsets.fromLTRB(20, 14, 20, 0),
          child: Text(
            '${p.total} video${p.total == 1 ? '' : 's'}${p.totalPages > 1 ? ' · page ${p.page} of ${p.totalPages}' : ''}',
            style: TextStyle(fontSize: 13, color: pr.ink3),
          ),
        ),
      if (_vLoading)
        const _VideoGridSkeleton()
      else if (_vError != null)
        EmptyState(icon: Icons.cloud_off_rounded, tone: PrTone.red, title: 'Couldn’t load videos', body: _vError, actionLabel: 'Retry', onAction: _loadVideos)
      else if (rows.isEmpty)
        const EmptyState(icon: Icons.play_circle_outline_rounded, title: 'No videos found', body: 'Try a different category or clear the search.')
      else ...[
        Padding(
          padding: const EdgeInsets.fromLTRB(16, 12, 16, 0),
          child: LayoutBuilder(builder: (context, c) {
            final w = (c.maxWidth - 12) / 2;
            return Wrap(spacing: 12, runSpacing: 16, children: [
              for (var i = 0; i < rows.length; i++)
                SizedBox(
                  width: w,
                  child: FadeUp(
                    delay: Duration(milliseconds: 30 * (i < 6 ? i : 6)),
                    child: _VideoCard(
                      video: rows[i],
                      onTap: () {
                        _pr.recordVideoView(rows[i].id);
                        openVideo(context, rows[i].url);
                      },
                    ),
                  ),
                ),
            ]);
          }),
        ),
        if (p != null && p.totalPages > 1)
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 20, 16, 0),
            child: PagerBar(
              page: p.page,
              totalPages: p.totalPages,
              onPrev: p.hasPrev ? () => _goToPage(p.page - 1) : null,
              onNext: p.hasNext ? () => _goToPage(p.page + 1) : null,
            ),
          ),
      ],
    ];
  }
}

/// A practice test: category badge, name, meta, best score + attempts, and recent-attempt bars.
class _TestCard extends StatelessWidget {
  final PracticeTestDto test;
  final PrTone tone;
  final IconData icon;
  final List<PracticeAttemptDto> attempts; // newest first
  final VoidCallback onTap;
  const _TestCard({required this.test, required this.tone, required this.icon, required this.attempts, required this.onTap});

  @override
  Widget build(BuildContext context) {
    final pr = context.pr;
    final t = test;
    final webOnlyHere = t.webOnly && !kIsWeb;
    final ink = pr.tone(tone).text;
    final best = attempts.isEmpty ? null : attempts.map((a) => a.pct).reduce((a, b) => a > b ? a : b);
    final recent = attempts.take(5).toList().reversed.toList(); // oldest → newest
    return PrCard(
      radius: PR.radiusXl,
      padding: const EdgeInsets.all(18),
      onTap: onTap,
      child: Row(children: [
        IconBadge(webOnlyHere ? Icons.laptop_mac_rounded : icon, tone: tone, size: 48),
        const SizedBox(width: 14),
        Expanded(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(t.name, maxLines: 2, overflow: TextOverflow.ellipsis, style: TextStyle(fontSize: 16, fontWeight: FontWeight.w600, color: pr.ink)),
            const SizedBox(height: 2),
            Text('${t.questionCount} question${t.questionCount == 1 ? '' : 's'} · ${t.durationMin} min${t.cutoff > 0 ? ' · pass ${t.cutoff}%' : ''}',
                style: TextStyle(fontSize: 13, color: pr.ink2)),
            const SizedBox(height: 8),
            if (webOnlyHere)
              Row(children: [
                Icon(Icons.open_in_new_rounded, size: 14, color: pr.priText),
                const SizedBox(width: 5),
                Flexible(child: Text('Available on web only · tap to open', style: TextStyle(fontSize: 12.5, fontWeight: FontWeight.w600, color: pr.priText))),
              ])
            else
              Row(children: [
                Text(best == null ? 'Not taken' : 'Best $best', style: TextStyle(fontSize: 12.5, fontWeight: FontWeight.w600, color: pr.ink)),
                const SizedBox(width: 10),
                Text(
                  attempts.isEmpty ? 'Unlimited attempts' : '${attempts.length} attempt${attempts.length == 1 ? '' : 's'}',
                  style: TextStyle(fontSize: 12.5, color: pr.ink3),
                ),
              ]),
          ]),
        ),
        if (recent.isNotEmpty) ...[
          const SizedBox(width: 8),
          SizedBox(
            width: 44,
            height: 40,
            child: Row(mainAxisAlignment: MainAxisAlignment.end, crossAxisAlignment: CrossAxisAlignment.end, children: [
              for (var i = 0; i < recent.length; i++) ...[
                if (i > 0) const SizedBox(width: 3),
                _GrowBar(height: 40 * (recent[i].pct.clamp(8, 100) / 100), color: ink.withValues(alpha: 0.8), delay: i),
              ],
            ]),
          ),
        ] else if (!webOnlyHere)
          Icon(Icons.play_arrow_rounded, size: 26, color: ink),
      ]),
    );
  }
}

class _GrowBar extends StatelessWidget {
  final double height;
  final Color color;
  final int delay;
  const _GrowBar({required this.height, required this.color, required this.delay});

  @override
  Widget build(BuildContext context) {
    final reduce = MediaQuery.maybeDisableAnimationsOf(context) ?? false;
    return TweenAnimationBuilder<double>(
      tween: Tween(begin: 0, end: 1),
      duration: reduce ? Duration.zero : Duration(milliseconds: 500 + 80 * delay),
      curve: Curves.easeOutCubic,
      builder: (_, v, _) => Container(width: 6, height: height * v, decoration: BoxDecoration(color: color, borderRadius: BorderRadius.circular(2))),
    );
  }
}

/// AI interview placeholder — practice AI interviews don't exist yet (drive AI rounds live in Drives).
class _AiInterviewCard extends StatelessWidget {
  const _AiInterviewCard();

  @override
  Widget build(BuildContext context) {
    return ClipRRect(
      borderRadius: BorderRadius.circular(26),
      child: Container(
        color: const Color(0xFF07130C),
        child: Stack(children: [
          Positioned(
            right: -80,
            top: -90,
            child: Container(
              width: 260,
              height: 260,
              decoration: const BoxDecoration(
                shape: BoxShape.circle,
                gradient: RadialGradient(colors: [Color(0x8C4CC47E), Color(0x004CC47E)], stops: [0, 0.68]),
              ),
            ),
          ),
          Positioned(
            right: 26,
            top: 26,
            child: Container(
              width: 64,
              height: 64,
              decoration: const BoxDecoration(
                shape: BoxShape.circle,
                gradient: RadialGradient(center: Alignment(-0.3, -0.4), colors: [Color(0xFF8BEAB4), Color(0xFF1F8A4C), Color(0xFF0C4E2A)], stops: [0, 0.55, 1]),
              ),
              child: const Icon(Icons.graphic_eq_rounded, color: Colors.white, size: 28),
            ),
          ),
          Padding(
            padding: const EdgeInsets.all(20),
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text('AI INTERVIEW', style: PR.caps(color: const Color(0xFF66D598), size: 11)),
              const SizedBox(height: 8),
              ConstrainedBox(
                constraints: const BoxConstraints(maxWidth: 220),
                child: Text('Talk it through, out loud.', style: PR.serif(32, color: Colors.white)),
              ),
              const SizedBox(height: 10),
              Text('An AI interviewer that asks, listens, and scores your answers — coming soon.',
                  style: TextStyle(fontSize: 14, color: Colors.white.withValues(alpha: 0.78), height: 1.4)),
              const SizedBox(height: 16),
              Container(
                height: 36,
                padding: const EdgeInsets.symmetric(horizontal: 14),
                decoration: BoxDecoration(color: Colors.white.withValues(alpha: 0.12), borderRadius: BorderRadius.circular(99)),
                child: const Row(mainAxisSize: MainAxisSize.min, children: [
                  Icon(Icons.schedule_rounded, size: 16, color: Colors.white),
                  SizedBox(width: 6),
                  Text('Coming soon', style: TextStyle(fontSize: 14, fontWeight: FontWeight.w600, color: Colors.white)),
                ]),
              ),
            ]),
          ),
        ]),
      ),
    );
  }
}

/// Horizontally scrolling filter chips (single select, `null` = All).
class _ChipRow extends StatelessWidget {
  final EdgeInsetsGeometry padding;
  final List<(String?, String)> items;
  final String? selected;
  final ValueChanged<String?> onSelect;
  final bool small;
  const _ChipRow({required this.padding, required this.items, required this.selected, required this.onSelect, this.small = false});

  @override
  Widget build(BuildContext context) {
    final pr = context.pr;
    return SizedBox(
      height: (small ? 32 : 36) + padding.vertical,
      child: ListView(
        scrollDirection: Axis.horizontal,
        padding: padding,
        children: [
          for (final (id, label) in items) ...[
            Pressable(
              onTap: () => onSelect(id),
              child: AnimatedContainer(
                duration: const Duration(milliseconds: 200),
                height: small ? 32 : 36,
                padding: EdgeInsets.symmetric(horizontal: small ? 12 : 14),
                alignment: Alignment.center,
                decoration: BoxDecoration(
                  color: id == selected ? pr.ink : pr.surface,
                  border: Border.all(color: id == selected ? pr.ink : pr.line2),
                  borderRadius: BorderRadius.circular(99),
                ),
                child: Text(label,
                    style: TextStyle(fontSize: small ? 13 : 14, fontWeight: FontWeight.w600, color: id == selected ? pr.bg : pr.ink2)),
              ),
            ),
            const SizedBox(width: 8),
          ],
        ],
      ),
    );
  }
}

/// A video tile: tinted 4:3 thumbnail with a glass play button and duration, then title + meta.
class _VideoCard extends StatelessWidget {
  final PrVideoDto video;
  final VoidCallback onTap;
  const _VideoCard({required this.video, required this.onTap});

  static const _hues = [Color(0xFF1F8A4C), Color(0xFF2563A8), Color(0xFF932222), Color(0xFF7C3AED), Color(0xFFB7791F), Color(0xFF17703D)];

  @override
  Widget build(BuildContext context) {
    final pr = context.pr;
    final v = video;
    final key = v.categoryName ?? v.title;
    final hue = _hues[key.codeUnits.fold<int>(0, (a, b) => a + b) % _hues.length];
    final meta = [v.companyName, v.categoryName, v.subCategoryName, v.source].where((s) => s != null && s.isNotEmpty).join(' · ');
    return Pressable(
      onTap: onTap,
      scale: 0.97,
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        AspectRatio(
          aspectRatio: 4 / 3,
          child: ClipRRect(
            borderRadius: BorderRadius.circular(18),
            child: DecoratedBox(
              decoration: BoxDecoration(
                gradient: LinearGradient(begin: Alignment.topLeft, end: const Alignment(1.4, 1.4), colors: [hue, const Color(0xFF0B1A12)]),
              ),
              child: Stack(children: [
                Positioned(
                  right: -50,
                  top: -50,
                  child: Container(
                    width: 140,
                    height: 140,
                    decoration: BoxDecoration(shape: BoxShape.circle, border: Border.all(color: Colors.white.withValues(alpha: 0.25))),
                  ),
                ),
                Center(
                  child: Container(
                    width: 40,
                    height: 40,
                    decoration: BoxDecoration(shape: BoxShape.circle, color: Colors.white.withValues(alpha: 0.22)),
                    child: const Icon(Icons.play_arrow_rounded, color: Colors.white, size: 24),
                  ),
                ),
                if (v.duration != null && v.duration!.isNotEmpty)
                  Positioned(
                    right: 8,
                    bottom: 8,
                    child: Container(
                      padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                      decoration: BoxDecoration(color: Colors.black.withValues(alpha: 0.5), borderRadius: BorderRadius.circular(6)),
                      child: Text(v.duration!, style: PR.mono(11.5, weight: FontWeight.w500, color: Colors.white)),
                    ),
                  ),
              ]),
            ),
          ),
        ),
        const SizedBox(height: 8),
        Text(v.title, maxLines: 2, overflow: TextOverflow.ellipsis, style: TextStyle(fontSize: 14, fontWeight: FontWeight.w600, height: 1.3, color: pr.ink)),
        if (meta.isNotEmpty) ...[
          const SizedBox(height: 2),
          Text(meta, maxLines: 1, overflow: TextOverflow.ellipsis, style: TextStyle(fontSize: 12.5, color: pr.ink3)),
        ],
        if (v.note != null && v.note!.isNotEmpty) ...[
          const SizedBox(height: 3),
          Text(v.note!, maxLines: 2, overflow: TextOverflow.ellipsis, style: TextStyle(fontSize: 12, color: pr.ink3, height: 1.35)),
        ],
      ]),
    );
  }
}

class _VideoGridSkeleton extends StatelessWidget {
  const _VideoGridSkeleton();
  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.fromLTRB(16, 16, 16, 0),
        child: LayoutBuilder(builder: (context, c) {
          final w = (c.maxWidth - 12) / 2;
          return Wrap(spacing: 12, runSpacing: 16, children: [
            for (var i = 0; i < 4; i++)
              SizedBox(
                width: w,
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Skeleton(height: w * 3 / 4, radius: 18),
                  const SizedBox(height: 8),
                  Skeleton(width: w * 0.8, height: 14),
                ]),
              ),
          ]);
        }),
      );
}
