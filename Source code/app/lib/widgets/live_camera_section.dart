import 'package:app/core/api_client.dart';
import 'package:app/core/theme.dart';
import 'package:app/models/live_camera.dart';
import 'package:app/widgets/liquid_glass.dart';
import 'package:app/widgets/live_stream_embed.dart';
import 'package:app/widgets/phone_camera_viewer.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/gestures.dart';
import 'package:flutter/material.dart';
import 'package:video_player/video_player.dart';

class LiveCameraSection extends StatefulWidget {
  const LiveCameraSection({
    super.key,
    required this.cameras,
    this.showHeader = true,
    this.subtitle = 'Theo dõi trực tiếp vùng sản xuất của lô nông sản này.',
    this.embedded = false,
  });

  final List<LiveCamera> cameras;
  final bool showHeader;
  final String subtitle;
  final bool embedded;

  @override
  State<LiveCameraSection> createState() => _LiveCameraSectionState();
}

class _LiveCameraSectionState extends State<LiveCameraSection> {
  int _selectedIndex = 0;
  int _playerEpoch = 0;
  final ScrollController _cameraListController = ScrollController();
  VideoPlayerController? _controller;
  String? _error;

  LiveCamera? get _selectedCamera =>
      widget.cameras.isEmpty ? null : widget.cameras[_selectedIndex];

  String _resolvedStreamUrl(LiveCamera camera) {
    if (camera.isPhoneCamera) return camera.streamUrl.trim();
    return resolveMediaUrl(camera.streamUrl);
  }

  bool _isImageFeed(String url) {
    final uri = Uri.tryParse(url);
    final path = (uri?.path ?? url).toLowerCase();
    return path.endsWith('.png') ||
        path.endsWith('.jpg') ||
        path.endsWith('.jpeg') ||
        path.endsWith('.webp') ||
        path.endsWith('.gif') ||
        path.endsWith('.bmp');
  }

  bool _isEmbedOnly(String url) {
    final uri = Uri.tryParse(url);
    if (uri == null) return false;
    final scheme = uri.scheme.toLowerCase();
    if (scheme != 'http' && scheme != 'https') return false;
    final host = uri.host.toLowerCase();
    return host == 'youtube.com' ||
        host.endsWith('.youtube.com') ||
        host == 'youtube-nocookie.com' ||
        host.endsWith('.youtube-nocookie.com') ||
        host == 'youtu.be' ||
        host == 'vimeo.com' ||
        host.endsWith('.vimeo.com');
  }

  @override
  void initState() {
    super.initState();
    final camera = _selectedCamera;
    if (camera != null) {
      _initializePlayer(camera);
    }
  }

  @override
  void didUpdateWidget(covariant LiveCameraSection oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (widget.cameras.isEmpty) {
      _playerEpoch++;
      final previous = _controller;
      _controller = null;
      _error = null;
      previous?.dispose();
      return;
    }

    if (_selectedIndex >= widget.cameras.length) {
      _selectedIndex = 0;
    }

    final camera = _selectedCamera;
    if (camera == null) return;

    final previousCamera = _selectedIndex < oldWidget.cameras.length
        ? oldWidget.cameras[_selectedIndex]
        : null;
    if (previousCamera == null ||
        previousCamera.id != camera.id ||
        previousCamera.streamUrl != camera.streamUrl) {
      _initializePlayer(camera);
    }
  }

  Future<void> _initializePlayer(LiveCamera camera) async {
    final epoch = ++_playerEpoch;
    final previous = _controller;
    _controller = null;
    _error = null;
    await previous?.dispose();
    if (!mounted || epoch != _playerEpoch) return;

    final resolvedUrl = _resolvedStreamUrl(camera);
    if (camera.isPhoneCamera ||
        _isImageFeed(resolvedUrl) ||
        kIsWeb ||
        _isEmbedOnly(resolvedUrl)) {
      if (mounted) setState(() {});
      return;
    }

    final parsedUri = Uri.tryParse(resolvedUrl);
    if (parsedUri == null || !parsedUri.hasScheme) {
      if (mounted) {
        setState(() => _error = 'Đường dẫn phát trực tiếp không hợp lệ.');
      }
      return;
    }

    final controller = VideoPlayerController.networkUrl(parsedUri);

    try {
      await controller.initialize();
      await controller.setLooping(true);
      if (!mounted || epoch != _playerEpoch) {
        await controller.dispose();
        return;
      }
      setState(() => _controller = controller);
      await controller.play();
    } catch (_) {
      await controller.dispose();
      if (!mounted || epoch != _playerEpoch) return;
      setState(() {
        _controller = null;
        _error = 'Không thể phát luồng trực tiếp trên thiết bị này.';
      });
    }
  }

  Future<void> _selectCamera(int index) async {
    if (index == _selectedIndex) return;
    setState(() => _selectedIndex = index);
    await _initializePlayer(widget.cameras[index]);
  }

  @override
  void dispose() {
    _cameraListController.dispose();
    _controller?.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final camera = _selectedCamera;
    if (camera == null) {
      return const SizedBox.shrink();
    }
    final resolvedUrl = _resolvedStreamUrl(camera);
    final isImage = !camera.isPhoneCamera && _isImageFeed(resolvedUrl);
    final useEmbeddedPlayer =
        !camera.isPhoneCamera && !isImage && (kIsWeb || _isEmbedOnly(resolvedUrl));

    final playerContent = Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        ClipRRect(
          borderRadius: BorderRadius.circular(14),
          child: AspectRatio(
            aspectRatio: 16 / 9,
            child: camera.isPhoneCamera
                ? PhoneCameraViewer(
                    key: ValueKey(camera.streamUrl),
                    camera: camera,
                  )
                : isImage
                ? _ImageCameraFeed(url: resolvedUrl, isActive: camera.isActive)
                : useEmbeddedPlayer
                ? LiveStreamEmbed(
                    key: ValueKey(resolvedUrl),
                    url: resolvedUrl,
                  )
                : _error != null
                ? Container(
                    color: const Color(0xFF141E18),
                    alignment: Alignment.center,
                    padding: const EdgeInsets.all(20),
                    child: Column(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        const Icon(
                          Icons.videocam_off_outlined,
                          color: Colors.white54,
                          size: 36,
                        ),
                        const SizedBox(height: 8),
                        Text(
                          _error!,
                          textAlign: TextAlign.center,
                          style: const TextStyle(
                            color: Colors.white70,
                            fontSize: 13,
                          ),
                        ),
                      ],
                    ),
                  )
                : _controller == null
                ? Container(
                    color: const Color(0xFF141E18),
                    alignment: Alignment.center,
                    child: const CircularProgressIndicator(color: Colors.white),
                  )
                : Stack(
                    fit: StackFit.expand,
                    children: [
                      VideoPlayer(_controller!),
                      const Positioned(
                        top: 10,
                        left: 10,
                        child: _LiveBadge(online: true),
                      ),
                    ],
                  ),
          ),
        ),
        if (widget.showHeader ||
            (!widget.embedded && camera.location.isNotEmpty)) ...[
          const SizedBox(height: 12),
          if (widget.showHeader)
            Text(
              camera.name,
              style: const TextStyle(
                fontWeight: FontWeight.w800,
                fontSize: 16,
                color: AppColors.ink,
              ),
            ),
          if ((!widget.embedded || widget.showHeader) &&
              camera.location.isNotEmpty) ...[
            if (widget.showHeader) const SizedBox(height: 4),
            Row(
              children: [
                const Icon(
                  Icons.location_on_outlined,
                  size: 16,
                  color: AppColors.muted,
                ),
                const SizedBox(width: 5),
                Expanded(
                  child: Text(
                    camera.location,
                    style: const TextStyle(
                      color: AppColors.muted,
                      fontSize: 13,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                ),
              ],
            ),
          ],
        ],
        if (widget.cameras.length > 1) ...[
          const SizedBox(height: 12),
          SizedBox(
            height: MediaQuery.textScalerOf(context)
                .scale(84)
                .clamp(84.0, 128.0),
            child: ScrollConfiguration(
              behavior: const MaterialScrollBehavior().copyWith(
                dragDevices: {
                  PointerDeviceKind.touch,
                  PointerDeviceKind.mouse,
                  PointerDeviceKind.trackpad,
                  PointerDeviceKind.stylus,
                },
              ),
              child: ListView.separated(
                controller: _cameraListController,
                scrollDirection: Axis.horizontal,
                physics: const BouncingScrollPhysics(),
                itemCount: widget.cameras.length,
                separatorBuilder: (_, _) => const SizedBox(width: 10),
                itemBuilder: (context, index) {
                  final item = widget.cameras[index];
                  final selected = index == _selectedIndex;

                  return Material(
                    color: selected ? AppColors.moss : AppColors.surfaceSubtle,
                    borderRadius: BorderRadius.circular(12),
                    child: InkWell(
                      borderRadius: BorderRadius.circular(12),
                      onTap: () => _selectCamera(index),
                      child: Container(
                        width: 158,
                        padding: const EdgeInsets.symmetric(
                          horizontal: 12,
                          vertical: 8,
                        ),
                        decoration: BoxDecoration(
                          borderRadius: BorderRadius.circular(12),
                          border: Border.all(
                            color: selected ? AppColors.pine : AppColors.border,
                            width: selected ? 1.5 : 1,
                          ),
                        ),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          mainAxisAlignment: MainAxisAlignment.center,
                          children: [
                            Row(
                              children: [
                                Container(
                                  width: 7,
                                  height: 7,
                                  decoration: const BoxDecoration(
                                    color: AppColors.danger,
                                    shape: BoxShape.circle,
                                  ),
                                ),
                                const SizedBox(width: 6),
                                const Text(
                                  'LIVE',
                                  style: TextStyle(
                                    fontWeight: FontWeight.w800,
                                    fontSize: 10.5,
                                    color: AppColors.danger,
                                  ),
                                ),
                              ],
                            ),
                            const SizedBox(height: 4),
                            Flexible(
                              child: Text(
                                item.name,
                                maxLines: 2,
                                overflow: TextOverflow.ellipsis,
                                style: TextStyle(
                                  fontSize: 13,
                                  fontWeight: selected
                                      ? FontWeight.w800
                                      : FontWeight.w700,
                                  color: AppColors.ink,
                                  height: 1.2,
                                ),
                              ),
                            ),
                          ],
                        ),
                      ),
                    ),
                  );
                },
              ),
            ),
          ),
        ],
      ],
    );

    if (widget.embedded) {
      return playerContent;
    }

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        if (widget.showHeader) ...[
          Text('Camera trực tiếp', style: Theme.of(context).textTheme.titleLarge),
          const SizedBox(height: 4),
          Text(
            widget.subtitle,
            style: Theme.of(context).textTheme.bodyMedium,
          ),
          const SizedBox(height: 12),
        ],
        GlassPanel(child: playerContent),
      ],
    );
  }
}

class _ImageCameraFeed extends StatelessWidget {
  const _ImageCameraFeed({required this.url, required this.isActive});

  final String url;
  final bool isActive;

  @override
  Widget build(BuildContext context) {
    return Stack(
      fit: StackFit.expand,
      children: [
        Image.network(
          url,
          fit: BoxFit.cover,
          cacheWidth: 960,
          loadingBuilder: (context, child, progress) {
            if (progress == null) return child;
            return Container(
              color: const Color(0xFF141E18),
              alignment: Alignment.center,
              child: const CircularProgressIndicator(color: Colors.white),
            );
          },
          errorBuilder: (_, _, _) => Container(
            color: const Color(0xFF141E18),
            alignment: Alignment.center,
            padding: const EdgeInsets.all(20),
            child: const Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                Icon(Icons.videocam_off_outlined, color: Colors.white54, size: 36),
                SizedBox(height: 8),
                Text(
                  'Không tải được khung hình từ camera.',
                  textAlign: TextAlign.center,
                  style: TextStyle(color: Colors.white70, fontSize: 13),
                ),
              ],
            ),
          ),
        ),
        Positioned(
          top: 10,
          left: 10,
          child: _LiveBadge(online: isActive),
        ),
      ],
    );
  }
}

class _LiveBadge extends StatelessWidget {
  const _LiveBadge({required this.online});

  final bool online;

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
      decoration: BoxDecoration(
        color: online ? AppColors.danger : Colors.black54,
        borderRadius: BorderRadius.circular(999),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Container(
            width: 6,
            height: 6,
            decoration: const BoxDecoration(
              color: Colors.white,
              shape: BoxShape.circle,
            ),
          ),
          const SizedBox(width: 5),
          Text(
            online ? 'LIVE' : 'OFFLINE',
            style: const TextStyle(
              color: Colors.white,
              fontWeight: FontWeight.w800,
              fontSize: 11,
            ),
          ),
        ],
      ),
    );
  }
}
