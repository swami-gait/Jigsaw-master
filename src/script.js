// Classic jigsaw knob profile along a normalized edge: u runs 0..1 along the
// edge from start to end, v is the perpendicular protrusion (0..~0.275).
const JIGSAW_EDGE_PROFILE = (() => {
    const segments = [];
    const addLine = (p1) => segments.push({ type: 'line', p1 });
    const addCurve = (c1, c2, p1) => segments.push({ type: 'curve', c1, c2, p1 });

    const cx = 0.5, cy = 0.16, r = 0.115;
    const circlePoint = (angle) => ({
        u: cx + r * Math.cos(angle),
        v: cy + r * Math.sin(angle)
    });

    // Straight lead-in from the start corner to the base of the tab
    addLine({ u: 0.40, v: 0 });

    // Shoulder curving into the neck on the left side of the tab
    const shoulderInset = 0.027;
    const aStart = 235 * Math.PI / 180;
    const pLeft = circlePoint(aStart);
    const tangentLeft = { u: Math.sin(aStart), v: -Math.cos(aStart) };
    addCurve(
        { u: 0.412, v: 0 },
        { u: pLeft.u - tangentLeft.u * shoulderInset, v: pLeft.v - tangentLeft.v * shoulderInset },
        pLeft
    );

    // Bulbous head: clockwise circular arc approximated with cubic beziers
    const arcAngles = [235, 160, 90, 20, -55]; // -55deg == 305deg
    for (let i = 0; i < arcAngles.length - 1; i++) {
        const t0 = arcAngles[i] * Math.PI / 180;
        const t1 = arcAngles[i + 1] * Math.PI / 180;
        const delta = t1 - t0;
        const k = (4 / 3) * Math.tan(delta / 4);
        const p0 = circlePoint(t0);
        const p1 = circlePoint(t1);
        addCurve(
            {
                u: p0.u + k * r * (-Math.sin(t0)),
                v: p0.v + k * r * Math.cos(t0)
            },
            {
                u: p1.u - k * r * (-Math.sin(t1)),
                v: p1.v - k * r * Math.cos(t1)
            },
            p1
        );
    }

    // Right shoulder coming back from the head to the baseline
    const aEnd = arcAngles[arcAngles.length - 1] * Math.PI / 180;
    const pRight = circlePoint(aEnd);
    const tangentRight = { u: Math.sin(aEnd), v: -Math.cos(aEnd) };
    addCurve(
        { u: pRight.u + tangentRight.u * shoulderInset, v: pRight.v + tangentRight.v * shoulderInset },
        { u: 0.588, v: 0 },
        { u: 0.60, v: 0 }
    );

    // Straight lead-out to the end corner
    addLine({ u: 1, v: 0 });

    return segments;
})();

class PuzzlePiece {
    constructor(game, x, y, width, height, tabTypes) {
        this.game = game;
        this.gridX = x; // Col index
        this.gridY = y; // Row index
        this.width = width;
        this.height = height;
        this.tabTypes = tabTypes; // { top, right, bottom, left } (0: flat, 1: tab, -1: blank)

        // Correct position based on the centered original image
        this.correctX = this.game.imageOffsetX + x * width;
        this.correctY = this.game.imageOffsetY + y * height;

        // Current position on canvas (randomized initially)
        this.currentX = Math.random() * (this.game.canvas.width - width * 2) + width;
        this.currentY = Math.random() * (this.game.canvas.height - height * 2) + height;

        this.isLocked = false;
        this.isVisible = false;
        this.inTray = false;
        this.trayX = 0;
        this.trayY = 0;
        this.trayScale = 1;

        // Create an offscreen canvas containing just this piece's image cut out
        this.pieceCanvas = document.createElement('canvas');
        this.pieceCanvas.width = Math.ceil(width * 2); // Extra space for tabs
        this.pieceCanvas.height = Math.ceil(height * 2);
        this.pieceCtx = this.pieceCanvas.getContext('2d');

        this.drawPieceShape();
    }

    getRenderScale() {
        if (this.inTray && this !== this.game.draggedPiece) {
            return this.trayScale || 1;
        }
        return 1;
    }

    drawPieceShape() {
        const ctx = this.pieceCtx;
        const w = this.width;
        const h = this.height;
        const oX = w * 0.5; // Offset to center the piece in the offscreen canvas
        const oY = h * 0.5;

        ctx.save();
        ctx.beginPath();
        // Path generation logic for jigsaw puzzle tab
        this.buildPath(ctx, oX, oY, w, h);
        ctx.clip();

        // Draw the image onto this piece's specific region
        const imgX = this.gridX * w;
        const imgY = this.gridY * h;

        // The image source is drawn so that the top-left of the piece aligns with oX, oY
        ctx.drawImage(this.game.image,
            imgX - oX, imgY - oY, w * 2, h * 2,
            0, 0, w * 2, h * 2);

        ctx.restore();

        // Add subtle shadow and border
        ctx.save();
        ctx.beginPath();
        this.buildPath(ctx, oX, oY, w, h);
        ctx.lineWidth = 1;
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.4)';
        ctx.stroke();
        ctx.restore();
    }

    // Generates the classic interlocking jigsaw outline (neck + bulbous head)
    buildPath(ctx, startX, startY, w, h) {
        const perpScale = Math.min(w, h);

        const buildEdge = (pt1, pt2, tabType) => {
            if (tabType === 0) {
                ctx.lineTo(pt2.x, pt2.y);
                return;
            }

            const dx = pt2.x - pt1.x;
            const dy = pt2.y - pt1.y;
            const len = Math.hypot(dx, dy);
            const ax = dx / len;
            const ay = dy / len;
            // Perpendicular normal; tabType flips it so adjacent pieces share the exact curve
            const nx = -ay * tabType * perpScale;
            const ny = ax * tabType * perpScale;

            const mapPoint = (p) => ({
                x: pt1.x + ax * p.u * len + nx * p.v,
                y: pt1.y + ay * p.u * len + ny * p.v
            });

            for (const seg of JIGSAW_EDGE_PROFILE) {
                if (seg.type === 'line') {
                    const p = mapPoint(seg.p1);
                    ctx.lineTo(p.x, p.y);
                } else {
                    const c1 = mapPoint(seg.c1);
                    const c2 = mapPoint(seg.c2);
                    const p = mapPoint(seg.p1);
                    ctx.bezierCurveTo(c1.x, c1.y, c2.x, c2.y, p.x, p.y);
                }
            }
        };

        ctx.moveTo(startX, startY);
        buildEdge({ x: startX, y: startY }, { x: startX + w, y: startY }, this.tabTypes.top);
        buildEdge({ x: startX + w, y: startY }, { x: startX + w, y: startY + h }, this.tabTypes.right);
        buildEdge({ x: startX + w, y: startY + h }, { x: startX, y: startY + h }, this.tabTypes.bottom);
        buildEdge({ x: startX, y: startY + h }, { x: startX, y: startY }, this.tabTypes.left);
        ctx.closePath();
    }

    draw(ctx) {
        const oX = this.width * 0.5;
        const oY = this.height * 0.5;
        const scale = this.getRenderScale();

        if (scale !== 1) {
            const centerX = this.currentX + oX;
            const centerY = this.currentY + oY;
            ctx.save();
            ctx.translate(centerX - scale * oX, centerY - scale * oY);
            ctx.scale(scale, scale);
            ctx.drawImage(this.pieceCanvas, -oX, -oY);
            ctx.restore();
        } else {
            // Draw the pre-rendered piece canvas
            ctx.drawImage(this.pieceCanvas, this.currentX - oX, this.currentY - oY);
        }

        // Draw glow effect if locked
        if (this.isLocked) {
            // Optional: highlight momentarily when locked
        }
    }

    containsPoint(px, py) {
        const scale = this.getRenderScale();
        const oX = this.width * 0.5;
        const oY = this.height * 0.5;
        const centerX = this.currentX + oX;
        const centerY = this.currentY + oY;
        const pad = 0.25 * Math.min(this.width, this.height) * scale;
        const halfW = (this.width * scale) / 2 + pad;
        const halfH = (this.height * scale) / 2 + pad;
        return px >= centerX - halfW && px <= centerX + halfW &&
            py >= centerY - halfH && py <= centerY + halfH;
    }
}

class JigsawGame {
    constructor() {
        this.app = document.getElementById('app');
        this.setupScreen = document.getElementById('setup-screen');
        this.gameScreen = document.getElementById('game-screen');
        this.winOverlay = document.getElementById('win-overlay');
        this.timeDisplay = document.getElementById('time-display');
        this.winTime = document.getElementById('win-time');
        this.winBestTime = document.getElementById('win-best-time');

        this.libraryImages = document.querySelectorAll('.library-img');
        this.thirukkuralBtn = document.getElementById('thirukkural-btn');

        this.imageUpload = document.getElementById('image-upload');
        this.imagePreview = document.getElementById('image-preview');
        this.previewContainer = document.getElementById('preview-container');
        this.removeBtn = document.getElementById('remove-image');
        this.startBtn = document.getElementById('start-btn');
        this.backBtn = document.getElementById('back-btn');
        this.peekBtn = document.getElementById('peek-btn');
        this.gridBtn = document.getElementById('grid-btn');
        this.refreshTrayBtn = document.getElementById('refresh-tray-btn');
        this.drawPieceBtn = document.getElementById('draw-piece-btn');
        this.drawPieceLabel = document.getElementById('draw-piece-label');
        this.traySummary = document.getElementById('tray-summary');
        this.exportPdfBtn = document.getElementById('export-pdf-btn');
        this.fullscreenBtn = document.getElementById('fullscreen-btn');
        this.playAgainBtn = document.getElementById('play-again-btn');
        this.closeWinBtn = document.getElementById('close-win-btn');

        this.howToPlayBtn = document.getElementById('how-to-play-btn');
        this.howToPlayModal = document.getElementById('how-to-play-modal');
        this.closeGuideBtn = document.getElementById('close-guide-btn');

        this.zoomInBtn = document.getElementById('zoom-in-btn');
        this.zoomOutBtn = document.getElementById('zoom-out-btn');
        this.zoomLabel = document.getElementById('zoom-label');
        this.zoomLevel = 1.0;


        // Custom panning engine variables
        this.isPanning = false;
        this.panStartX = 0;
        this.panStartY = 0;
        this.initialScrollLeft = 0;
        this.initialScrollTop = 0;

        // Warning Modal
        this.warningOverlay = document.getElementById('warning-overlay');
        this.pdfSizeSelect = document.getElementById('pdf-size-select');
        this.warningExportBtn = document.getElementById('warning-export-btn');
        this.warningProceedBtn = document.getElementById('warning-proceed-btn');

        this.difficultyRadios = document.querySelectorAll('input[name="difficulty"]');

        this.canvas = document.getElementById('puzzle-canvas');
        this.canvasStage = document.getElementById('canvas-stage');
        this.ctx = this.canvas.getContext('2d');

        this.image = null;
        this.sourceImage = null;
        this.scaledImage = null;
        this.pieces = [];
        this.gridSize = 3; // Default
        this.trayArea = null;
        this.trayLayout = null;
        this._resizeRaf = null;

        this.isPeeking = false;
        this.draggedPiece = null;
        this.dragOffsetX = 0;
        this.dragOffsetY = 0;

        this.placedCount = 0;
        this.totalCount = 0;
        this.isThirukkuralMode = false;
        this.defaultTrayPieces = 3;
        this.maxTrayPieces = 12;
        this.isGridVisible = false;

        // Selected image metadata (kept for Play Again / restart behaviour)
        this.selectedLibrarySrc = null;
        this.selectedImageTitle = '';
        this.customUploadDataUrl = null;

        this.snapEffects = [];
        this.isAnimatingEffects = false;

        // For synthetic audio
        this.audioCtx = null;
        this.audioUnlocked = false;

        this.startTime = 0;
        this.elapsedTime = 0;
        this.timerInterval = null;

        this.bindEvents();
    }

    bindEvents() {
        this.libraryImages.forEach(img => {
            img.addEventListener('click', (e) => this.handleLibrarySelection(e.target));
        });

        if (this.thirukkuralBtn) {
            this.thirukkuralBtn.addEventListener('click', () => this.selectThirukkural());
        }

        this.imageUpload.addEventListener('change', (e) => this.handleImageUpload(e));
        this.removeBtn.addEventListener('click', () => this.removeImage());
        this.startBtn.addEventListener('click', () => this.startGame());
        this.backBtn.addEventListener('click', () => this.quitGame());
        this.playAgainBtn.addEventListener('click', () => this.startSoloAgain());
        if (this.closeWinBtn) {
            this.closeWinBtn.addEventListener('click', () => {
                this.winOverlay.classList.add('hidden');
            });
        }

        if (this.howToPlayBtn) {
            this.howToPlayBtn.addEventListener('click', () => { this.howToPlayModal.classList.remove('hidden'); });
            this.closeGuideBtn.addEventListener('click', () => { this.howToPlayModal.classList.add('hidden'); });
        }

        this.peekBtn.addEventListener('pointerdown', () => { this.isPeeking = true; this.draw(); });
        this.peekBtn.addEventListener('pointerup', () => { this.isPeeking = false; this.draw(); });
        this.peekBtn.addEventListener('pointerleave', () => { this.isPeeking = false; this.draw(); });

        if (this.gridBtn) {
            this.gridBtn.addEventListener('click', () => {
                this.isGridVisible = !this.isGridVisible;
                if (this.isGridVisible) {
                    this.gridBtn.classList.add('active');
                } else {
                    this.gridBtn.classList.remove('active');
                }
                this.draw();
            });
        }

        if (this.refreshTrayBtn) {
            this.refreshTrayBtn.addEventListener('click', () => this.refreshTray());
        }
        if (this.drawPieceBtn) {
            this.drawPieceBtn.addEventListener('click', () => this.drawExtraPiece());
        }

        if (this.zoomInBtn) this.zoomInBtn.addEventListener('click', () => this.handleZoom(0.1));
        if (this.zoomOutBtn) this.zoomOutBtn.addEventListener('click', () => this.handleZoom(-0.1));

        if (this.fullscreenBtn) {
            this.fullscreenBtn.addEventListener('click', () => this.toggleFullscreen());
        }
        if (this.exportPdfBtn) {
            // Default header button exports to A4
            this.exportPdfBtn.addEventListener('click', () => this.exportToPDF('a4'));
        }

        if (this.warningExportBtn) {
            this.warningExportBtn.addEventListener('click', () => {
                const size = this.pdfSizeSelect ? this.pdfSizeSelect.value : 'a4';
                this.exportToPDF(size);
            });
        }
        if (this.warningProceedBtn) {
            this.warningProceedBtn.addEventListener('click', () => {
                this.warningOverlay.classList.add('hidden');
                this.startTimer();
            });
        }

        // Canvas interactivity
        this.canvas.addEventListener('pointerdown', (e) => this.handlePointerDown(e));
        this.canvas.addEventListener('pointermove', (e) => this.handlePointerMove(e));
        window.addEventListener('pointerup', (e) => this.handlePointerUp(e));

        window.addEventListener('resize', () => this.scheduleViewportResize());
        window.addEventListener('orientationchange', () => this.scheduleViewportResize());
        if (window.visualViewport) {
            window.visualViewport.addEventListener('resize', () => this.scheduleViewportResize());
        }
        document.addEventListener('fullscreenchange', () => this.scheduleViewportResize());
        const canvasContainer = document.getElementById('canvas-container');
        canvasContainer.addEventListener('scroll', () => {
            if (this.winOverlay && !this.winOverlay.classList.contains('hidden')) {
                this.positionWinOverlay();
            }
        }, { passive: true });
        if (typeof ResizeObserver !== 'undefined') {
            this._containerObserver = new ResizeObserver(() => this.scheduleViewportResize());
            this._containerObserver.observe(canvasContainer);
        }
    }

    scheduleViewportResize() {
        if (this._resizeRaf) cancelAnimationFrame(this._resizeRaf);
        this._resizeRaf = requestAnimationFrame(() => {
            this._resizeRaf = null;
            this.resizeCanvas();
        });
    }

    handleZoom(delta) {
        if (!this.pieces || this.pieces.length === 0) return;
        const container = document.getElementById('canvas-container');
        const oldZoom = this.zoomLevel;
        let newZoom = Math.max(0.3, Math.min(oldZoom + delta, 2.0));
        newZoom = Math.round(newZoom * 100) / 100;
        if (newZoom === oldZoom) return;

        // Keep the point at the centre of the viewport stable while zooming.
        const centerLogX = (container.scrollLeft + container.clientWidth / 2) / oldZoom;
        const centerLogY = (container.scrollTop + container.clientHeight / 2) / oldZoom;

        this.zoomLevel = newZoom;
        this.applyZoomTransform();
        // Compute pan limits directly from the scaled logical canvas instead of
        // reading scrollWidth/scrollHeight, which can still report the pre-transform
        // bounds until the browser has applied the new transform.
        const maxScrollX = Math.max(0, this.logicalW * newZoom - container.clientWidth);
        const maxScrollY = Math.max(0, this.logicalH * newZoom - container.clientHeight);
        const targetLeft = Math.max(0, Math.min(centerLogX * newZoom - container.clientWidth / 2, maxScrollX));
        const targetTop = Math.max(0, Math.min(centerLogY * newZoom - container.clientHeight / 2, maxScrollY));
        container.scrollLeft = targetLeft;
        container.scrollTop = targetTop;

        // The browser only exposes the new transformed scroll bounds after a
        // style/layout flush, so re-apply the intended scroll position once the
        // frame layout is ready.
        const seq = (this._zoomSeq = (this._zoomSeq || 0) + 1);
        const applyScroll = () => {
            if (this._zoomSeq !== seq || this.zoomLevel !== newZoom) return;
            container.scrollLeft = targetLeft;
            container.scrollTop = targetTop;
        };
        requestAnimationFrame(applyScroll);
        setTimeout(applyScroll, 0);
    }

    applyZoomTransform() {
        if (!this.canvas) return;
        this.canvas.style.transform = `scale(${this.zoomLevel})`;
        this.canvas.style.marginRight = '0px';
        this.canvas.style.marginBottom = '0px';
        // Give the stage real layout dimensions matching the zoomed canvas so
        // #canvas-container always has the correct scrollable pan area.
        if (this.canvasStage && this.logicalW && this.logicalH) {
            this.canvasStage.style.width = `${this.logicalW * this.zoomLevel}px`;
            this.canvasStage.style.height = `${this.logicalH * this.zoomLevel}px`;
        }
        if (this.zoomLabel) {
            this.zoomLabel.textContent = Math.round(this.zoomLevel * 100) + '%';
        }
    }

    handleLibrarySelection(imgElement) {
        if (!imgElement.classList.contains('library-img')) return;

        this.isThirukkuralMode = false;

        // Clear custom upload if any
        this.removeImage(false);

        // Remove selection from others
        this.libraryImages.forEach(img => img.classList.remove('selected'));
        if (this.thirukkuralBtn) this.thirukkuralBtn.classList.remove('selected');

        // Add selection to clicked
        imgElement.classList.add('selected');

        const src = imgElement.getAttribute('data-src');
        if (!src) return;
        this.selectedLibrarySrc = src;
        this.selectedImageTitle = imgElement.alt || 'Puzzle';
        this.customUploadDataUrl = null;

        const img = new Image();
        img.onload = () => {
            this.image = img;
            this.startBtn.disabled = false;
        };
        img.src = src;
    }

    toggleFullscreen() {
        if (!document.fullscreenElement) {
            document.documentElement.requestFullscreen().catch(err => {
                console.warn(`Error attempting to enable fullscreen: ${err.message}`);
            });
        } else {
            if (document.exitFullscreen) {
                document.exitFullscreen();
            }
        }
    }

    exportToPDF(format = 'a4') {
        console.log("exportToPDF called:", {
            piecesExist: !!this.pieces,
            piecesLen: this.pieces ? this.pieces.length : 0,
            jspdfExist: !!window.jspdf
        });

        if (!this.pieces || this.pieces.length === 0 || !window.jspdf) {
            console.log("Early exit from exportToPDF");
            return;
        }

        try {
            // Determine a high-DPI scaling factor for larger paper formats
            let qualityScale = 1;
            if (format === 'a3') qualityScale = 1.5;
            if (format === 'a2') qualityScale = 2.0;

            // Create an offscreen canvas matching the scaled puzzle board
            const exportCanvas = document.createElement('canvas');
            exportCanvas.width = this.scaledW * qualityScale;
            exportCanvas.height = this.scaledH * qualityScale;

            const eCtx = exportCanvas.getContext('2d');

            // Scale the drawing context so the math remains standard but the pixel density increases
            eCtx.scale(qualityScale, qualityScale);

            // Draw the base image directly from the main game object reference
            eCtx.drawImage(this.image, 0, 0, this.scaledW, this.scaledH);

            // Draw the puzzle cutlines
            eCtx.strokeStyle = 'rgba(0, 0, 0, 0.8)';
            eCtx.lineWidth = 3;

            this.pieces.forEach(p => {
                const localX = p.correctX - this.imageOffsetX;
                const localY = p.correctY - this.imageOffsetY;

                eCtx.save();
                eCtx.translate(localX, localY);
                eCtx.beginPath();
                p.buildPath(eCtx, 0, 0, p.width, p.height);
                eCtx.stroke();
                eCtx.restore();
            });

            // Initialize jsPDF
            const { jsPDF } = window.jspdf;
            const orientation = this.scaledW > this.scaledH ? 'l' : 'p';
            const doc = new jsPDF({
                orientation: orientation,
                unit: 'mm',
                format: format
            });

            const pageWidth = doc.internal.pageSize.getWidth();
            const pageHeight = doc.internal.pageSize.getHeight();

            // Add minimal margins
            const margin = 10;
            const maxW = pageWidth - margin * 2;
            const maxH = pageHeight - margin * 2;

            const ratio = Math.min(maxW / this.scaledW, maxH / this.scaledH);
            const printW = this.scaledW * ratio;
            const printH = this.scaledH * ratio;

            const offsetX = (pageWidth - printW) / 2;
            const offsetY = (pageHeight - printH) / 2;

            const imgData = exportCanvas.toDataURL('image/jpeg', 0.9);
            doc.addImage(imgData, 'JPEG', offsetX, offsetY, printW, printH);
            doc.save('Jigsaw_Puzzle_Printable.pdf');
            console.log("PDF generated and save triggered successfully.");
        } catch (error) {
            console.error("PDF Export failed:", error);
            alert("Failed to export PDF: " + error.message);
        }
    }

    wrapText(ctx, text, x, y, maxWidth, lineHeight, forceCenter = false) {
        const words = text.split(' ');
        let line = '';
        let currentY = y;
        let isFirstLine = true;
        const originalAlign = ctx.textAlign;

        let rightJustifiedX = x;
        if (originalAlign === 'center') {
            rightJustifiedX = x + (maxWidth / 2);
        } else if (originalAlign === 'left' || originalAlign === 'start') {
            rightJustifiedX = x + maxWidth;
        }

        for (let n = 0; n < words.length; n++) {
            const testLine = line + words[n]; // measure without trailing space
            const metrics = ctx.measureText(testLine);
            const testWidth = metrics.width;

            if (testWidth > maxWidth && n > 0) {
                if (isFirstLine) {
                    ctx.textAlign = originalAlign;
                    ctx.fillText(line.trim(), x, currentY);
                    isFirstLine = false;
                } else {
                    ctx.textAlign = forceCenter ? originalAlign : 'right';
                    const drawX = forceCenter ? x : rightJustifiedX;
                    ctx.fillText(line.trim(), drawX, currentY);
                }

                line = words[n] + ' ';
                currentY += lineHeight;
            } else {
                line = testLine + ' ';
            }
        }

        if (isFirstLine) {
            ctx.textAlign = originalAlign;
            ctx.fillText(line.trim(), x, currentY);
        } else {
            ctx.textAlign = forceCenter ? originalAlign : 'right';
            const drawX = forceCenter ? x : rightJustifiedX;
            ctx.fillText(line.trim(), drawX, currentY);
        }

        ctx.textAlign = originalAlign;
        return currentY + lineHeight;
    }

    updateTimerDisplay() {
        const m = Math.floor(this.elapsedTime / 60).toString().padStart(2, '0');
        const s = (this.elapsedTime % 60).toString().padStart(2, '0');
        const timeStr = `${m}:${s}`;
        if (this.timeDisplay) this.timeDisplay.textContent = timeStr;
        return timeStr;
    }

    selectThirukkural() {
        this.isThirukkuralMode = true;
        this.removeImage(false);
        this.libraryImages.forEach(img => img.classList.remove('selected'));
        if (this.thirukkuralBtn) this.thirukkuralBtn.classList.add('selected');
        this.selectedLibrarySrc = null;
        this.selectedImageTitle = 'Thirukkural';
        this.customUploadDataUrl = null;
        this.startBtn.disabled = false;
    }

    async generateThirukkuralImage(targetAR = 1.5) {
        if (typeof THIRUKKURAL_DATA === 'undefined' || THIRUKKURAL_DATA.length === 0) return null;

        // Wait for all fonts (like Noto Sans Tamil) to be fully loaded
        await document.fonts.ready;

        // Pick a random kural
        const randomIndex = Math.floor(Math.random() * THIRUKKURAL_DATA.length);
        const kural = THIRUKKURAL_DATA[randomIndex];

        // Create an offscreen canvas for our puzzle image
        // Match width dynamically so it perfectly hugs the screen aspect ratio
        const canvas = document.createElement('canvas');
        canvas.height = 1200;
        canvas.width = Math.floor(canvas.height * targetAR);
        const ctx = canvas.getContext('2d');

        // Draw elegant gradient background
        const gradient = ctx.createLinearGradient(0, 0, canvas.width, canvas.height);
        const hue1 = Math.floor(Math.random() * 360);
        const hue2 = (hue1 + 40 + Math.random() * 60) % 360;

        gradient.addColorStop(0, `hsl(${hue1}, 70%, 20%)`);
        gradient.addColorStop(1, `hsl(${hue2}, 80%, 15%)`);

        ctx.fillStyle = gradient;
        ctx.fillRect(0, 0, canvas.width, canvas.height);

        // Add subtle pattern or noise (optional, simulating meditation vibes)
        ctx.fillStyle = 'rgba(255,255,255,0.02)';
        for (let i = 0; i < 1500; i++) {
            ctx.beginPath();
            ctx.arc(Math.random() * canvas.width, Math.random() * canvas.height, Math.random() * 3, 0, Math.PI * 2);
            ctx.fill();
        }

        // Typography setup: adapt margins and wrap text so the Kural stays as
        // large and legible as possible on both portrait and landscape boards.
        const fontStack = '"Latha", "Vijaya", "Nirmala UI", "Mukta Malar", "Tamil MN", "Noto Sans Tamil", sans-serif';
        const sidePad = Math.max(40, canvas.width * 0.055);
        const maxTextWidth = Math.max(80, canvas.width - sidePad * 2);
        const wrapLines = (text, maxWidth) => {
            const words = String(text).split(/\s+/).filter(Boolean);
            const lines = [];
            let line = '';
            for (const word of words) {
                const candidate = line ? `${line} ${word}` : word;
                if (line && ctx.measureText(candidate).width > maxWidth) {
                    lines.push(line);
                    line = word;
                } else {
                    line = candidate;
                }
            }
            if (line) lines.push(line);
            return lines;
        };

        const titleFontSize = Math.round(Math.max(34, Math.min(56, canvas.width * 0.04)));
        const titleText = `Kural ${kural.number}`;
        const verticalPad = Math.max(56, canvas.height * 0.065);
        const maxContentH = canvas.height - verticalPad * 2;

        let tamilFontSize = Math.round(Math.max(52, Math.min(106, canvas.width * 0.085)));
        let block = null;
        while (tamilFontSize >= 28) {
            ctx.font = `700 ${tamilFontSize}px ${fontStack}`;
            const lines1 = wrapLines(kural.line1, maxTextWidth);
            const lines2 = wrapLines(kural.line2, maxTextWidth);
            if (lines1.length <= 2 && lines2.length <= 2) {
                const englishFontSize = Math.round(Math.max(22, tamilFontSize * 0.46));
                ctx.font = `italic ${englishFontSize}px "Outfit", sans-serif`;
                const transLines = wrapLines(kural.translation, maxTextWidth);

                const titleH = Math.round(titleFontSize * 1.15);
                const titleGap = Math.max(24, Math.round(canvas.height * 0.032));
                const tamilLH = Math.round(tamilFontSize * 1.28);
                const kuralGap = Math.round(tamilFontSize * 0.14);
                const sectionGap = Math.max(30, Math.round(canvas.height * 0.045));
                const engLH = Math.round(englishFontSize * 1.35);
                const tamilBlockH = lines1.length * tamilLH + kuralGap + lines2.length * tamilLH;
                const totalH = titleH + titleGap + tamilBlockH + sectionGap + transLines.length * engLH;

                if (totalH <= maxContentH) {
                    block = { lines1, lines2, transLines, englishFontSize, titleH, titleGap, tamilLH, kuralGap, sectionGap, engLH, totalH };
                    break;
                }
            }
            tamilFontSize -= 2;
        }

        if (!block) {
            // Extreme fallback (should not be reached on supported sizes).
            tamilFontSize = 28;
            ctx.font = `700 ${tamilFontSize}px ${fontStack}`;
            const lines1 = wrapLines(kural.line1, maxTextWidth);
            const lines2 = wrapLines(kural.line2, maxTextWidth);
            const englishFontSize = 22;
            ctx.font = `italic ${englishFontSize}px "Outfit", sans-serif`;
            const transLines = wrapLines(kural.translation, maxTextWidth);
            const titleH = Math.round(titleFontSize * 1.15);
            const titleGap = 20;
            const tamilLH = Math.round(tamilFontSize * 1.28);
            const kuralGap = 4;
            const sectionGap = 24;
            const engLH = Math.round(englishFontSize * 1.35);
            const totalH = titleH + titleGap + lines1.length * tamilLH + kuralGap + lines2.length * tamilLH + sectionGap + transLines.length * engLH;
            block = { lines1, lines2, transLines, englishFontSize, titleH, titleGap, tamilLH, kuralGap, sectionGap, engLH, totalH };
        }

        let y = Math.round((canvas.height - block.totalH) / 2);
        ctx.textAlign = 'center';
        ctx.textBaseline = 'top';

        ctx.fillStyle = 'rgba(255, 255, 255, 0.62)';
        ctx.font = `600 ${titleFontSize}px "Outfit", sans-serif`;
        ctx.fillText(titleText, canvas.width / 2, y);
        y += block.titleH + block.titleGap;

        ctx.fillStyle = '#ffffff';
        ctx.font = `700 ${tamilFontSize}px ${fontStack}`;
        for (const line of block.lines1) {
            ctx.fillText(line, canvas.width / 2, y);
            y += block.tamilLH;
        }
        y += block.kuralGap;
        for (const line of block.lines2) {
            ctx.fillText(line, canvas.width / 2, y);
            y += block.tamilLH;
        }
        y += block.sectionGap;

        ctx.fillStyle = 'rgba(255, 255, 255, 0.84)';
        ctx.font = `italic ${block.englishFontSize}px "Outfit", sans-serif`;
        for (const line of block.transLines) {
            ctx.fillText(line, canvas.width / 2, y);
            y += block.engLH;
        }

        return canvas;
    }

    handleImageUpload(e) {
        this.isThirukkuralMode = false;
        const file = e.target.files[0];
        if (!file) return;

        // Clear library selection
        this.libraryImages.forEach(img => img.classList.remove('selected'));
        if (this.thirukkuralBtn) this.thirukkuralBtn.classList.remove('selected');
        this.selectedLibrarySrc = null;
        this.selectedImageTitle = file.name || 'Custom Image';
        this.customUploadDataUrl = null;

        const reader = new FileReader();
        reader.onload = (event) => {
            const img = new Image();
            img.onload = () => {
                this.image = img;
                this.customUploadDataUrl = event.target.result;
                this.imagePreview.src = event.target.result;
                this.previewContainer.classList.remove('hidden');
                this.startBtn.disabled = false;
            };
            img.src = event.target.result;
        };
        reader.readAsDataURL(file);
    }

    removeImage(clearSelection = true) {
        this.image = null;
        this.imageUpload.value = '';
        this.imagePreview.src = '';
        this.previewContainer.classList.add('hidden');
        if (clearSelection) {
            this.startBtn.disabled = true;
            this.libraryImages.forEach(img => img.classList.remove('selected'));
            if (this.thirukkuralBtn) this.thirukkuralBtn.classList.remove('selected');
            this.selectedLibrarySrc = null;
            this.selectedImageTitle = '';
            this.customUploadDataUrl = null;
        }
    }

    getGridDimensions() {
        let diff = 3;
        const radios = document.querySelectorAll('.grid-selector input[type="radio"]');
        radios.forEach(r => {
            if (r.checked) diff = parseInt(r.value);
        });

        // Use standard NxN grid for all modes now that canvas scaling solves text fitment
        return { cols: diff, rows: diff, diff: diff };
    }

    async startGame() {
        this.initAudio();
        if (this.isThirukkuralMode) {
            this.startBtn.disabled = true; // prevent double clicks

            const container = document.getElementById('canvas-container');
            const cw = Math.max(1, container.clientWidth);
            const ch = Math.max(1, container.clientHeight);
            const constraints = this.getLayoutConstraints(cw, ch);
            const boardAR = constraints.boardMaxW / constraints.boardMaxH;
            // Portrait screens benefit from a taller card; landscape screens
            // stay near a classic ~3:2 jigsaw silhouette.
            const targetAR = Math.max(0.68, Math.min(1.5, boardAR));

            this.image = await this.generateThirukkuralImage(targetAR);
            this.startBtn.disabled = false;
        }
        if (!this.image) return;

        const dims = this.getGridDimensions();
        this.gridCols = dims.cols;
        this.gridRows = dims.rows;
        this.gridSize = dims.diff; // Maintain diff for tracking best times

        this.setupScreen.classList.remove('active');
        this.gameScreen.classList.add('active');
        this.winOverlay.classList.add('hidden');
        if (this.timerInterval) clearInterval(this.timerInterval);
        if (this.winTimeout) clearTimeout(this.winTimeout);

        this.resizeCanvas();
        this.initPuzzle();

        // Warning intercept for extremely high piece counts on all devices
        if (this.gridSize >= 15) {
            this.warningOverlay.classList.remove('hidden');
            this.elapsedTime = 0;
            this.updateTimerDisplay();
            // Pause here, waiting for user to 'Proceed' or 'Export'
            return;
        }

        this.startTimer();
    }

    startTimer() {
        if (this.timerInterval) clearInterval(this.timerInterval);
        this.elapsedTime = 0;
        this.startTime = Date.now();
        const tick = () => {
            this.elapsedTime = Math.max(0, Math.floor((Date.now() - this.startTime) / 1000));
            this.updateTimerDisplay();
        };
        tick();
        this.timerInterval = setInterval(tick, 500);
        this.updateTrayUI();
    }

    quitGame() {
        if (this.timerInterval) clearInterval(this.timerInterval);
        if (this.winTimeout) clearTimeout(this.winTimeout);

        this.winOverlay.classList.add('hidden');
        this.gameScreen.classList.remove('active');
        this.setupScreen.classList.add('active');
        this.pieces = [];
        this.draggedPiece = null;
        this.isPanning = false;
        this.updateTrayUI();
        if (this.logicalW) {
            this.ctx.clearRect(0, 0, this.logicalW, this.logicalH);
        } else {
            this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
        }
    }

    getLayoutConstraints(cw, ch, trayCount = 3) {
        const minDim = Math.min(cw, ch);
        const isLandscape = cw > ch * 1.05;
        const margin = Math.max(5, Math.min(12, minDim * 0.018));
        const gap = Math.max(5, Math.min(12, minDim * 0.02));
        const zoomReserve = Math.max(36, Math.min(52, ch * 0.11));
        const n = Math.max(3, Math.min(this.maxTrayPieces || 12, trayCount));
        let boardMaxW;
        let boardMaxH;
        let trayMinW = 0;
        let trayMinH = 0;

        if (isLandscape) {
            trayMinW = Math.max(120, Math.min(cw * 0.26, 280));
            boardMaxW = Math.max(40, cw - margin * 2 - gap - trayMinW);
            boardMaxH = Math.max(40, ch - margin * 2);
        } else {
            // Keep the default 3-piece tray compact so the puzzle board gets the
            // foreground space; only grow the reserved tray when extra pieces
            // are explicitly drawn into it.
            const baseTray = Math.max(134, Math.min(150, ch * 0.195));
            const extraStep = Math.max(10, Math.min(20, ch * 0.025));
            trayMinH = Math.max(110, Math.min(ch * 0.36, 300, baseTray + (n - 3) * extraStep));
            boardMaxW = Math.max(40, cw - margin * 2);
            boardMaxH = Math.max(40, ch - margin - zoomReserve - margin - gap - trayMinH);
        }

        return { cw, ch, minDim, isLandscape, margin, gap, zoomReserve, boardMaxW, boardMaxH, trayMinW, trayMinH };
    }

    computeBoardLayout(cw, ch, imgW, imgH, trayCount = 3) {
        const c = this.getLayoutConstraints(cw, ch, trayCount);
        const rawScale = Math.min(c.boardMaxW / imgW, c.boardMaxH / imgH);
        const scaledW = Math.max(1, Math.floor(imgW * rawScale));
        const scaledH = Math.max(1, Math.floor(imgH * rawScale));
        let imageOffsetX;
        let imageOffsetY;
        let trayArea;

        if (c.isLandscape) {
            // Keep the generated puzzle aspect close to a classic board shape
            // instead of stretching it into a very wide strip.
            const trayW = Math.max(0, Math.min(
                c.cw - c.margin * 2 - scaledW - c.gap,
                Math.max(c.trayMinW, Math.min(c.cw * 0.34, 320))
            ));
            const groupW = scaledW + c.gap + trayW;
            const groupOffsetX = c.margin + Math.max(0, (c.cw - c.margin * 2 - groupW) / 2);
            imageOffsetX = groupOffsetX;
            imageOffsetY = c.margin + Math.max(0, (c.ch - c.margin * 2 - scaledH) / 2);
            const trayX = imageOffsetX + scaledW + c.gap;
            trayArea = {
                x: trayX,
                y: c.margin,
                w: trayW,
                h: Math.max(0, c.ch - c.margin - c.zoomReserve - c.margin)
            };
        } else {
            imageOffsetX = (c.cw - scaledW) / 2;
            imageOffsetY = c.margin;
            const trayY = imageOffsetY + scaledH + c.gap;
            trayArea = {
                x: c.margin,
                y: trayY,
                w: Math.max(0, c.cw - c.margin * 2),
                h: Math.max(0, c.ch - c.margin - c.zoomReserve - trayY)
            };
        }

        return { ...c, scaledW, scaledH, imageOffsetX, imageOffsetY, trayArea };
    }

    applyLayoutMetrics(layout) {
        const dpr = window.devicePixelRatio || 1;
        this.layout = layout;
        this.isLandscapeMode = layout.isLandscape;
        this.scaledW = layout.scaledW;
        this.scaledH = layout.scaledH;
        this.imageOffsetX = layout.imageOffsetX;
        this.imageOffsetY = layout.imageOffsetY;
        this.trayArea = layout.trayArea;
        this.logicalW = layout.cw;
        this.logicalH = layout.ch;

        this.canvas.width = Math.round(layout.cw * dpr);
        this.canvas.height = Math.round(layout.ch * dpr);
        this.canvas.style.width = `${layout.cw}px`;
        this.canvas.style.height = `${layout.ch}px`;
        if (this.canvasStage) {
            this.canvasStage.style.width = `${layout.cw}px`;
            this.canvasStage.style.height = `${layout.ch}px`;
        }
        this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    createScaledPuzzleImage() {
        const source = this.sourceImage;
        if (!source) return;
        const scaledCanvas = document.createElement('canvas');
        scaledCanvas.width = Math.max(1, Math.round(this.scaledW));
        scaledCanvas.height = Math.max(1, Math.round(this.scaledH));
        const sCtx = scaledCanvas.getContext('2d');
        sCtx.drawImage(source, 0, 0, scaledCanvas.width, scaledCanvas.height);
        this.scaledImage = scaledCanvas;
        // Keep this.image as the scaled board bitmap used for pieces and peeking.
        this.image = scaledCanvas;
    }

    resizeCanvas() {
        if (!this.gameScreen.classList.contains('active')) return;

        const container = document.getElementById('canvas-container');
        const cw = Math.max(1, container.clientWidth);
        const ch = Math.max(1, container.clientHeight);

        if (this.pieces && this.pieces.length > 0 && this.sourceImage) {
            if (Math.abs(cw - this.logicalW) < 1 && Math.abs(ch - this.logicalH) < 1) return;
            this.relayoutForResize();
            return;
        }

        this.logicalW = cw;
        this.logicalH = ch;
        const dpr = window.devicePixelRatio || 1;
        this.canvas.width = Math.round(cw * dpr);
        this.canvas.height = Math.round(ch * dpr);
        this.canvas.style.width = `${cw}px`;
        this.canvas.style.height = `${ch}px`;
        this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        this.applyZoomTransform();
    }

    relayoutForResize() {
        if (!this.pieces || !this.pieces.length || !this.sourceImage) return;
        const container = document.getElementById('canvas-container');
        const cw = Math.max(1, container.clientWidth);
        const ch = Math.max(1, container.clientHeight);
        const oldScaledW = this.scaledW;
        const oldScaledH = this.scaledH;
        const oldOffsetX = this.imageOffsetX;
        const oldOffsetY = this.imageOffsetY;

        const states = this.pieces.map(p => ({
            p,
            wasLocked: p.isLocked,
            wasInTray: p.inTray,
            wasVisible: p.isVisible,
            relX: oldScaledW ? ((p.currentX + p.width / 2) - oldOffsetX) / oldScaledW : 0,
            relY: oldScaledH ? ((p.currentY + p.height / 2) - oldOffsetY) / oldScaledH : 0
        }));

        this.draggedPiece = null;
        this.isPanning = false;

        const trayCount = Math.max(3, this.getTrayPieceCount());
        const layout = this.computeBoardLayout(cw, ch, this.sourceImage.width, this.sourceImage.height, trayCount);
        this._layoutTrayCount = trayCount;
        this.applyLayoutMetrics(layout);
        this.createScaledPuzzleImage();

        const pWidth = this.scaledW / this.gridCols;
        const pHeight = this.scaledH / this.gridRows;

        for (const state of states) {
            const p = state.p;
            p.width = pWidth;
            p.height = pHeight;
            p.correctX = this.imageOffsetX + p.gridX * pWidth;
            p.correctY = this.imageOffsetY + p.gridY * pHeight;
            p.pieceCanvas.width = Math.ceil(pWidth * 2);
            p.pieceCanvas.height = Math.ceil(pHeight * 2);
            p.pieceCtx = p.pieceCanvas.getContext('2d');
            p.drawPieceShape();
            p.trayScale = 1;

            if (state.wasLocked) {
                p.currentX = p.correctX;
                p.currentY = p.correctY;
            } else if (state.wasInTray) {
                // Tray layout assigns the new slot and scale below.
            } else if (state.wasVisible) {
                const newCenterX = this.imageOffsetX + state.relX * this.scaledW;
                const newCenterY = this.imageOffsetY + state.relY * this.scaledH;
                const tabPad = 0.285 * Math.min(p.width, p.height);
                const minX = Math.min(tabPad, Math.max(0, (this.logicalW - p.width) / 2));
                const maxX = Math.max(minX, this.logicalW - p.width - tabPad);
                const minY = Math.min(tabPad, Math.max(0, (this.logicalH - p.height) / 2));
                const maxY = Math.max(minY, this.logicalH - p.height - tabPad);
                p.currentX = Math.max(minX, Math.min(newCenterX - p.width / 2, maxX));
                p.currentY = Math.max(minY, Math.min(newCenterY - p.height / 2, maxY));
            }
        }

        this.layoutTrayPieces();
        this.applyZoomTransform();
        if (this.winOverlay && !this.winOverlay.classList.contains('hidden')) {
            this.positionWinOverlay();
        }
        this.updateTrayUI();
        this.draw();
    }

    initPuzzle() {
        this.pieces = [];
        this.draggedPiece = null;
        this.isPanning = false;
        this.placedCount = 0;
        this.totalCount = this.gridCols * this.gridRows;
        this.updateProgress();

        const container = document.getElementById('canvas-container');
        const cw = Math.max(1, container.clientWidth);
        const ch = Math.max(1, container.clientHeight);

        // If the game is restarted with the same unchanged image, this.image is
        // our previous scaled bitmap; reuse the full-resolution source for the new layout.
        const source = (this.image && this.image === this.scaledImage && this.sourceImage)
            ? this.sourceImage
            : this.image;
        if (!source) return;
        this.sourceImage = source;

        const layout = this.computeBoardLayout(cw, ch, source.width, source.height, 3);
        this._layoutTrayCount = 3;
        this.applyLayoutMetrics(layout);
        this.createScaledPuzzleImage();

        // Reset Camera Zoom and panning to a clean full-board view
        this.zoomLevel = 1.0;
        this.applyZoomTransform();
        container.scrollLeft = 0;
        container.scrollTop = 0;

        this.totalCount = this.gridCols * this.gridRows;
        this.updateProgress();

        this.createPieces();
    }

    createPieces() {
        const pWidth = this.scaledW / this.gridCols;
        const pHeight = this.scaledH / this.gridRows;

        // Generate tab configurations
        const horizontalTabs = []; // row-major, size: gridRows * (gridCols+1)
        const verticalTabs = [];   // row-major, size: (gridRows+1) * gridCols

        for (let y = 0; y <= this.gridRows; y++) {
            if (!horizontalTabs[y]) horizontalTabs[y] = [];
            for (let x = 0; x <= this.gridCols; x++) {
                horizontalTabs[y][x] = Math.random() > 0.5 ? 1 : -1;
            }
        }

        for (let x = 0; x <= this.gridCols; x++) {
            if (!verticalTabs[x]) verticalTabs[x] = [];
            for (let y = 0; y <= this.gridRows; y++) {
                verticalTabs[x][y] = Math.random() > 0.5 ? 1 : -1;
            }
        }

        for (let y = 0; y < this.gridRows; y++) {
            for (let x = 0; x < this.gridCols; x++) {
                const tabTypes = {
                    top: y === 0 ? 0 : horizontalTabs[y][x],
                    right: x === this.gridCols - 1 ? 0 : verticalTabs[x + 1][y],
                    bottom: y === this.gridRows - 1 ? 0 : -horizontalTabs[y + 1][x],
                    left: x === 0 ? 0 : -verticalTabs[x][y]
                };

                this.pieces.push(new PuzzlePiece(this, x, y, pWidth, pHeight, tabTypes));
            }
        }

        // Shuffle the pieces array so they spawn completely randomly instead of row-by-row
        for (let i = this.pieces.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [this.pieces[i], this.pieces[j]] = [this.pieces[j], this.pieces[i]];
        }

        this.pieces.forEach(p => {
            p.isVisible = false;
            p.inTray = false;
        });

        // Initialize tray: start with 3 pieces in the tray and refill on demand
        this.refillTrayToDefault();

        this.updateTrayUI();
        this.animLoop();
    }

    getTraySpawnPosition(p) {
        const area = this.trayArea;
        if (!area) return { x: 0, y: 0 };
        return {
            x: area.x + area.w / 2 - p.width / 2,
            y: area.y + area.h / 2 - p.height / 2
        };
    }

    // Lay tray pieces out in a tidy, non-overlapping grid inside the reserved
    // tray area. Pieces scale down only when needed so all visible pieces fit.
    layoutTrayPieces() {
        if (!this.pieces || !this.trayArea || !this.gridCols || !this.gridRows) return;
        const trayPieces = this.pieces.filter(p => !p.isLocked && p.isVisible && p.inTray && p !== this.draggedPiece);
        if (!trayPieces.length) return;

        const area = this.trayArea;
        if (area.w < 12 || area.h < 12) return;

        const pW = this.scaledW / this.gridCols;
        const pH = this.scaledH / this.gridRows;
        // Include the classic tab overhang in the footprint so pieces never collide.
        const overhang = 0.285 * Math.min(pW, pH);
        const footW = pW + overhang * 2;
        const footH = pH + overhang * 2;
        const n = trayPieces.length;
        const pad = Math.max(2, Math.min(8, Math.min(area.w, area.h) * 0.02));
        const availW = Math.max(10, area.w - pad * 2);
        const availH = Math.max(10, area.h - pad * 2);
        const gap = Math.max(2, Math.min(10, Math.min(pW, pH) * 0.12));

        let best = null;
        for (let cols = 1; cols <= n; cols++) {
            const rows = Math.ceil(n / cols);
            const sW = (availW - (cols - 1) * gap) / (cols * footW);
            const sH = (availH - (rows - 1) * gap) / (rows * footH);
            const rawScale = Math.min(sW, sH);
            if (!isFinite(rawScale) || rawScale <= 0.02) continue;
            const cand = { cols, rows, s: Math.min(1, rawScale) };
            let take = false;
            if (!best) {
                take = true;
            } else if (cand.s > best.s + 0.04) {
                take = true;
            } else if (Math.abs(cand.s - best.s) <= 0.04) {
                // In portrait prefer wider rows; in landscape prefer a taller column.
                if (this.isLandscapeMode) {
                    take = cand.cols < best.cols || (cand.cols === best.cols && cand.rows < best.rows);
                } else {
                    take = cand.cols > best.cols;
                }
            }
            if (take) best = cand;
        }
        if (!best) return;

        const s = best.s;
        const cols = best.cols;
        const rows = best.rows;
        const fw = footW * s;
        const fh = footH * s;
        const totalH = rows * fh + (rows - 1) * gap;
        const startY = area.y + pad + Math.min(16, Math.max(0, (availH - totalH) / 2));

        for (let r = 0; r < rows; r++) {
            const rowStart = r * cols;
            const rowCount = Math.min(cols, n - rowStart);
            if (rowCount <= 0) continue;
            const rowW = rowCount * fw + (rowCount - 1) * gap;
            const startX = area.x + (area.w - rowW) / 2;
            for (let c = 0; c < rowCount; c++) {
                const p = trayPieces[rowStart + c];
                const slotCenterX = startX + c * (fw + gap) + fw / 2;
                const slotCenterY = startY + r * (fh + gap) + fh / 2;
                p.currentX = slotCenterX - p.width / 2;
                p.currentY = slotCenterY - p.height / 2;
                p.trayX = p.currentX;
                p.trayY = p.currentY;
                p.trayScale = s;
            }
        }
        this.trayLayout = best;
    }

    spawnPieceInTray(p) {
        p.isVisible = true;
        p.inTray = true;
        p.trayScale = 1;
        const pos = this.getTraySpawnPosition(p);
        p.currentX = pos.x;
        p.currentY = pos.y;
        p.trayX = pos.x;
        p.trayY = pos.y;
        this.layoutTrayPieces();
    }

    getTrayPieceCount() {
        if (!this.pieces) return 0;
        let count = 0;
        for (const p of this.pieces) {
            if (!p.isLocked && p.inTray) count++;
        }
        return count;
    }

    getHiddenPiecesList() {
        if (!this.pieces) return [];
        return this.pieces.filter(p => !p.isLocked && !p.isVisible);
    }

    // Keep the tray stocked with at least the default number of available
    // pieces. Extra pieces can be drawn manually with drawExtraPiece().
    refillTrayToDefault() {
        if (!this.pieces || !this.pieces.length) return 0;
        const hidden = this.getHiddenPiecesList();
        if (!hidden.length) return 0;
        let trayCount = this.getTrayPieceCount();
        let revealed = 0;
        while (trayCount < this.defaultTrayPieces && hidden.length) {
            this.spawnPieceInTray(hidden.shift());
            trayCount++;
            revealed++;
        }
        return revealed;
    }

    drawExtraPiece() {
        if (!this.pieces || this.pieces.length === 0) return;

        const trayCount = this.getTrayPieceCount();
        if (trayCount >= this.maxTrayPieces) return;

        const hidden = this.getHiddenPiecesList();
        if (!hidden.length) return;
        this.spawnPieceInTray(hidden[0]);
        this.updateTrayUI();
        this.draw();
    }

    updateTrayUI() {
        if (!this.traySummary || !this.drawPieceBtn) return;
        if (!this.gameScreen || !this.gameScreen.classList.contains('active') ||
            !this.pieces || this.pieces.length === 0) {
            this.traySummary.textContent = 'Tray 0 · Pile 0';
            this.drawPieceBtn.disabled = true;
            if (this.drawPieceLabel) this.drawPieceLabel.textContent = 'Draw Piece';
            this.drawPieceBtn.title = 'Draw another piece into the tray';
            return;
        }
        const trayCount = this.getTrayPieceCount();
        const hiddenCount = this.getHiddenPiecesList().length;
        const full = trayCount >= this.maxTrayPieces;
        this.traySummary.textContent = `Tray ${trayCount} · Pile ${hiddenCount}`;
        this.drawPieceBtn.disabled = hiddenCount === 0 || full;

        let label = 'Draw Piece';
        let hint = 'Draw another piece into the tray';
        if (full) {
            label = 'Tray Full';
            hint = `Tray is full (${this.maxTrayPieces} pieces max)`;
        } else if (hiddenCount === 0) {
            label = 'Pile Empty';
            hint = 'No hidden pieces remain';
        }
        if (this.drawPieceLabel) this.drawPieceLabel.textContent = label;
        this.drawPieceBtn.title = hint;

        // Reflow board/tray space when the number of tray pieces changes so
        // the board stays as large as possible during normal 3-piece play.
        const desiredTrayCount = Math.max(3, Math.min(this.maxTrayPieces || 12, trayCount));
        if (!this._isRelayingOut && this._layoutTrayCount &&
            desiredTrayCount !== this._layoutTrayCount &&
            !this.draggedPiece && this.sourceImage && this.pieces && this.pieces.length) {
            this._isRelayingOut = true;
            try {
                this.relayoutForResize();
            } finally {
                this._isRelayingOut = false;
            }
        }
    }

    refreshTray() {
        if (!this.pieces || this.pieces.length === 0) return;

        // Only swap tray pieces; loose pieces already on the board stay put.
        const frozen = this.pieces.filter(p => !p.isLocked && p.isVisible && p.inTray &&
            p === this.draggedPiece);
        let trayPieces = this.pieces.filter(p => !p.isLocked && p.isVisible && p.inTray && p !== this.draggedPiece);
        let hiddenPieces = this.pieces.filter(p => !p.isLocked && !p.isVisible);

        if (hiddenPieces.length === 0) return; // No hidden pieces left to swap with

        const currentTrayCount = trayPieces.length + frozen.length;

        // Hide current unlocked tray pieces
        trayPieces.forEach(p => {
            p.isVisible = false;
            p.inTray = false;
        });

        // Pool all remaining unlocked tray/hidden pieces
        let availablePool = [...hiddenPieces, ...trayPieces];

        // Shuffle the pool using Fisher-Yates
        for (let i = availablePool.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [availablePool[i], availablePool[j]] = [availablePool[j], availablePool[i]];
        }

        // Preserve a larger hand-drawn tray size, but refill to default if short.
        const targetTray = Math.min(this.maxTrayPieces, Math.max(currentTrayCount, this.defaultTrayPieces));
        const spawnSlots = Math.max(0, targetTray - frozen.length);
        const numToShow = Math.min(spawnSlots, availablePool.length);
        for (let i = 0; i < numToShow; i++) {
            this.spawnPieceInTray(availablePool[i]);
        }

        this.updateTrayUI();
        this.playSnapSound(); // Nice pop sound for feedback
        this.draw();
    }

    updateProgress() {
        document.getElementById('placed-count').textContent = this.placedCount;
        document.getElementById('total-count').textContent = this.totalCount;
        if (this.placedCount === this.totalCount && this.totalCount > 0) {

            if (this.timerInterval) clearInterval(this.timerInterval);
            const timeStr = this.updateTimerDisplay();

            // Save best time logic
            let bestKey = 'bestTime_' + (this.isThirukkuralMode ? 'thirukkural_' : 'custom_') + this.gridSize;
            let bestStr = localStorage.getItem(bestKey);
            let bestTime = bestStr ? parseInt(bestStr) : null;

            if (!bestTime || this.elapsedTime < bestTime) {
                bestTime = this.elapsedTime;
                localStorage.setItem(bestKey, bestTime.toString());
            }

            const bm = Math.floor(bestTime / 60).toString().padStart(2, '0');
            const bs = (bestTime % 60).toString().padStart(2, '0');

            if (this.winTime) this.winTime.textContent = timeStr;
            if (this.winBestTime) this.winBestTime.textContent = `${bm}:${bs}`;

            if (this.winTimeout) clearTimeout(this.winTimeout);
            this.winTimeout = setTimeout(() => {
                this.positionWinOverlay();
                this.winOverlay.classList.remove('hidden');
            }, 500);
        }
    }

    positionWinOverlay() {
        if (!this.winOverlay || !this.trayArea || !this.canvas) return;
        const container = document.getElementById('canvas-container');
        if (!container) return;
        const area = this.trayArea;
        const canvasRect = this.canvas.getBoundingClientRect();
        const containerRect = container.getBoundingClientRect();
        const scaleX = canvasRect.width / Math.max(1, this.logicalW || 1);
        const scaleY = canvasRect.height / Math.max(1, this.logicalH || 1);

        let left = canvasRect.left + area.x * scaleX;
        let top = canvasRect.top + area.y * scaleY;
        let right = left + area.w * scaleX;
        let bottom = top + area.h * scaleY;

        // Clip the docked panel to the visible canvas container.
        left = Math.max(left, containerRect.left + 4);
        top = Math.max(top, containerRect.top + 4);
        right = Math.min(right, containerRect.right - 4);
        bottom = Math.min(bottom, containerRect.bottom - 4);

        // If zoom/pan has moved the tray area out of view, keep the panel
        // accessible in the lower part of the visible canvas.
        const minW = Math.min(130, Math.max(0, containerRect.width - 8));
        const minH = 96;
        if (right - left < minW || bottom - top < minH) {
            left = containerRect.left + 8;
            right = containerRect.right - 8;
            top = Math.max(containerRect.top + 8, containerRect.bottom - Math.min(150, containerRect.height - 16));
            bottom = containerRect.bottom - 8;
        }

        this.winOverlay.style.left = `${left}px`;
        this.winOverlay.style.top = `${top}px`;
        this.winOverlay.style.width = `${Math.max(0, right - left)}px`;
        this.winOverlay.style.height = `${Math.max(0, bottom - top)}px`;
        this.winOverlay.classList.add('win-docked');
    }

    animLoop() {
        this.draw();
        // Since we only need to redraw on interaction, we don't strict loop RequestAnimationFrame
        // unless adding continuous animations.
    }

    initAudio() {
        if (!this.audioCtx) {
            try {
                const AudioContext = window.AudioContext || window.webkitAudioContext;
                this.audioCtx = new AudioContext();
            } catch (e) {
                console.warn("Web Audio API not supported", e);
            }
        }
        if (this.audioCtx && this.audioCtx.state === 'suspended') {
            this.audioCtx.resume();
        }
        this.audioUnlocked = true;
    }

    playSnapSound() {
        if (!this.audioCtx) return;
        
        if (this.audioCtx.state === 'suspended') {
            this.audioCtx.resume();
        }

        try {
            const osc = this.audioCtx.createOscillator();
            const gain = this.audioCtx.createGain();
            
            osc.connect(gain);
            gain.connect(this.audioCtx.destination);
            
            // A short, pleasant "wooden tap" or "bubble pop" sound
            osc.type = 'sine';
            const startTime = this.audioCtx.currentTime;
            
            // Pitch sweep dropping fast gives a percussive 'chunk' or 'pop' and feels physical
            osc.frequency.setValueAtTime(400, startTime);
            osc.frequency.exponentialRampToValueAtTime(100, startTime + 0.05);
            
            // Envelope
            gain.gain.setValueAtTime(0, startTime);
            gain.gain.linearRampToValueAtTime(0.5, startTime + 0.01);
            gain.gain.exponentialRampToValueAtTime(0.01, startTime + 0.08);
            
            osc.start(startTime);
            osc.stop(startTime + 0.1);
        } catch(e) {
            console.warn("Audio playback failed", e);
        }
    }

    triggerSnapEffect(piece) {
        this.snapEffects.push({
            x: piece.currentX + (piece.width / 2),
            y: piece.currentY + (piece.height / 2),
            radius: Math.min(piece.width, piece.height) * 0.2,
            maxRadius: Math.max(piece.width, piece.height) * 0.8,
            alpha: 1.0,
            piece: piece
        });
        
        if (!this.isAnimatingEffects) {
            this.isAnimatingEffects = true;
            this.effectsLoop();
        }
    }

    effectsLoop() {
        if (!this.snapEffects || this.snapEffects.length === 0) {
            this.isAnimatingEffects = false;
            this.draw(); // Final clean draw
            return;
        }

        this.draw(); // Draw standard board

        this.ctx.save();
        for (let i = this.snapEffects.length - 1; i >= 0; i--) {
            let effect = this.snapEffects[i];
            
            // Draw piece flash
            this.ctx.fillStyle = `rgba(255, 255, 255, ${effect.alpha * 0.5})`;
            this.ctx.fillRect(effect.piece.currentX, effect.piece.currentY, effect.piece.width, effect.piece.height);
            
            // Draw expanding ripple
            this.ctx.beginPath();
            this.ctx.arc(effect.x, effect.y, effect.radius, 0, Math.PI * 2);
            this.ctx.strokeStyle = `rgba(255, 255, 255, ${effect.alpha})`;
            this.ctx.lineWidth = 4 + (effect.alpha * 4);
            this.ctx.stroke();

            // Animate properties
            effect.radius += 8; // Expand rate
            effect.alpha -= 0.05; // Fade rate

            if (effect.alpha <= 0) {
                this.snapEffects.splice(i, 1);
            }
        }
        this.ctx.restore();

        requestAnimationFrame(() => this.effectsLoop());
    }

    draw() {
        this.ctx.clearRect(0, 0, this.logicalW, this.logicalH);

        // Always draw the faint base placeholder outline to guide the user's drop zone 
        this.ctx.strokeStyle = 'rgba(255, 255, 255, 0.15)';
        this.ctx.lineWidth = 2;
        this.ctx.strokeRect(this.imageOffsetX, this.imageOffsetY, this.scaledW, this.scaledH);

        // Friendly, fitted text hint for empty boards (kept inside the board on every screen)
        if (this.placedCount === 0 && !this.isPeeking && this.scaledW > 40 && this.scaledH > 40) {
            const maxTextW = Math.max(40, this.scaledW - Math.min(28, this.scaledW * 0.08));
            const centerX = this.imageOffsetX + (this.scaledW / 2);
            const centerY = this.imageOffsetY + (this.scaledH / 2);
            const fitFont = (text, weight, desired, minSize) => {
                let size = Math.max(minSize, desired);
                this.ctx.font = `${weight} ${size}px Outfit, sans-serif`;
                while (size > minSize && this.ctx.measureText(text).width > maxTextW) {
                    size -= 0.5;
                    this.ctx.font = `${weight} ${size}px Outfit, sans-serif`;
                }
                return size;
            };

            const mainText = 'Drag the jigsaw pieces here 🧩';
            const mainSize = fitFont(mainText, 600, Math.min(28, this.scaledW / 22, this.scaledH * 0.14), 8);
            const showSubs = this.scaledH >= 110 && this.scaledW >= 180;
            let sub1Text = '';
            let sub2Text = '';
            let sub1Size = 0;
            let sub2Size = 0;
            let gap1 = 0;
            let gap2 = 0;

            if (showSubs) {
                sub1Text = 'Hold Peek (Eye icon) to see the completed puzzle image.';
                sub2Text = 'Toggle Grid to get a helpful outline overlay.';
                const subDesired = Math.max(8, Math.min(16, this.scaledW / 36, this.scaledH * 0.075));
                sub1Size = fitFont(sub1Text, 400, subDesired, 7.5);
                sub2Size = fitFont(sub2Text, 400, subDesired, 7.5);
                gap1 = Math.max(8, mainSize * 0.55);
                gap2 = Math.max(4, sub1Size * 0.35);
            }

            const totalH = mainSize + (showSubs ? gap1 + sub1Size + gap2 + sub2Size : 0);
            let y = centerY - totalH / 2 + mainSize / 2;
            this.ctx.textAlign = 'center';
            this.ctx.textBaseline = 'middle';

            this.ctx.fillStyle = 'rgba(255, 255, 255, 0.28)';
            this.ctx.font = `600 ${mainSize}px Outfit, sans-serif`;
            this.ctx.fillText(mainText, centerX, y);

            if (showSubs) {
                y += mainSize / 2 + gap1 + sub1Size / 2;
                this.ctx.fillStyle = 'rgba(255, 255, 255, 0.18)';
                this.ctx.font = `400 ${sub1Size}px Outfit, sans-serif`;
                this.ctx.fillText(sub1Text, centerX, y);

                y += sub1Size / 2 + gap2 + sub2Size / 2;
                this.ctx.font = `400 ${sub2Size}px Outfit, sans-serif`;
                this.ctx.fillText(sub2Text, centerX, y);
            }
        }

        // Draw locked pieces first (bottom layer)
        this.pieces.filter(p => p.isLocked).forEach(p => p.draw(this.ctx));

        if (this.isPeeking && this.image) {
            // Draw the hint image over the locked pieces, hide the clutter
            this.ctx.globalAlpha = 0.4;
            this.ctx.drawImage(this.image, this.imageOffsetX, this.imageOffsetY, this.scaledW, this.scaledH);
            this.ctx.globalAlpha = 1.0;
        } else {
            if (this.isGridVisible) {
                // Draw puzzle piece outlines as a guide map
                this.ctx.strokeStyle = 'rgba(255, 255, 255, 0.2)';
                this.ctx.lineWidth = 1.5;
                this.pieces.forEach(p => {
                    this.ctx.save();
                    this.ctx.translate(p.correctX, p.correctY);
                    this.ctx.beginPath();
                    p.buildPath(this.ctx, 0, 0, p.width, p.height);
                    this.ctx.stroke();
                    this.ctx.restore();
                });
            }

            // Draw unlocked pieces
            this.pieces.filter(p => !p.isLocked && p !== this.draggedPiece && p.isVisible).forEach(p => p.draw(this.ctx));

            // Draw dragged piece on top
            if (this.draggedPiece) {
                this.draggedPiece.draw(this.ctx);
            }
        }
    }

    getLibraryPuzzleOptions() {
        const options = [];
        this.libraryImages.forEach(img => {
            if (!img.classList.contains('library-img')) return;
            const src = img.getAttribute('data-src');
            if (src) options.push({ src, title: img.alt || 'Puzzle' });
        });
        return options;
    }

    loadImageSrc(src) {
        return new Promise((resolve, reject) => {
            const img = new Image();
            img.onload = () => resolve(img);
            img.onerror = () => reject(new Error('Could not load image.'));
            img.src = src;
        });
    }

    // Solo "Play Again": start a fresh round immediately instead of dropping
    // back to setup with the same selection. A new random built-in puzzle (or
    // a new Thirukkural) is chosen when the previous puzzle was one of those;
    // custom uploads keep their image but get a fresh cut and shuffle.
    async startSoloAgain() {
        if (!this.image) return;
        if (this.isThirukkuralMode) {
            await this.startGame();
            return;
        }
        if (this.selectedLibrarySrc && !this.customUploadDataUrl) {
            const options = this.getLibraryPuzzleOptions()
                .filter(o => o.src !== this.selectedLibrarySrc);
            if (options.length) {
                const pick = options[Math.floor(Math.random() * options.length)];
                try {
                    const img = await this.loadImageSrc(pick.src);
                    this.image = img;
                    this.selectedLibrarySrc = pick.src;
                    this.selectedImageTitle = pick.title;
                    this.libraryImages.forEach(el => {
                        if (!el.classList.contains('library-img')) return;
                        el.classList.toggle('selected', el.getAttribute('data-src') === pick.src);
                    });
                    if (this.thirukkuralBtn) this.thirukkuralBtn.classList.remove('selected');
                } catch (e) { /* keep current image if loading fails */ }
            }
        } else if (this.customUploadDataUrl) {
            try {
                this.image = await this.loadImageSrc(this.customUploadDataUrl);
            } catch (e) { /* keep current image if loading fails */ }
        }
        await this.startGame();
    }

    handlePointerDown(e) {
        if (this.isPeeking) return;
        // Hide the Win UI automatically if the player taps the board to explore!
        if (this.placedCount === this.totalCount) {
            this.winOverlay.classList.add('hidden');
        }

        const rect = this.canvas.getBoundingClientRect();

        // Transform CSS display pixels into raw internal Canvas texture pixels
        const scaleX = this.logicalW / rect.width;
        const scaleY = this.logicalH / rect.height;

        const px = (e.clientX - rect.left) * scaleX;
        const py = (e.clientY - rect.top) * scaleY;

        // Find topmost unlocked piece under pointer
        const unlocked = this.pieces.filter(p => !p.isLocked && p.isVisible);
        for (let i = unlocked.length - 1; i >= 0; i--) {
            const p = unlocked[i];
            if (p.containsPoint(px, py)) {
                this.draggedPiece = p;
                this.dragOffsetX = px - p.currentX;
                this.dragOffsetY = py - p.currentY;
                // Move piece to end of array to draw top
                const idx = this.pieces.indexOf(p);
                this.pieces.splice(idx, 1);
                this.pieces.push(p);
                this.draw();
                return;
            }
        }

        // No piece hit! Ignite custom camera panning engine!
        const container = document.getElementById('canvas-container');
        this.isPanning = true;
        this.panStartX = e.clientX;
        this.panStartY = e.clientY;
        this.initialScrollLeft = container.scrollLeft;
        this.initialScrollTop = container.scrollTop;
    }

    handlePointerMove(e) {
        if (this.isPanning) {
            const container = document.getElementById('canvas-container');
            container.scrollLeft = this.initialScrollLeft - (e.clientX - this.panStartX);
            container.scrollTop = this.initialScrollTop - (e.clientY - this.panStartY);
            return;
        }

        if (!this.draggedPiece) return;

        e.preventDefault(); // Prevent scrolling on touch devices while dragging
        const rect = this.canvas.getBoundingClientRect();

        const scaleX = this.logicalW / rect.width;
        const scaleY = this.logicalH / rect.height;

        const px = (e.clientX - rect.left) * scaleX;
        const py = (e.clientY - rect.top) * scaleY;

        let targetX = px - this.dragOffsetX;
        let targetY = py - this.dragOffsetY;

        // Keep the whole piece body inside the interactive canvas so it can
        // never become stranded or visually truncated at a viewport edge.
        targetX = Math.max(0, Math.min(targetX, Math.max(0, this.logicalW - this.draggedPiece.width)));
        targetY = Math.max(0, Math.min(targetY, Math.max(0, this.logicalH - this.draggedPiece.height)));

        this.draggedPiece.currentX = targetX;
        this.draggedPiece.currentY = targetY;

        this.draw();
    }

    handlePointerUp(e) {
        this.isPanning = false;

        if (!this.draggedPiece) return;

        const p = this.draggedPiece;
        const snapThreshold = Math.min(p.width, p.height) * 0.3; // Responsive snap threshold
        const trayMoveThreshold = Math.max(4, Math.min(p.width, p.height) * 0.2);

        // A small tap/release near the tray spawn keeps the piece in the tray.
        if (p.inTray &&
            Math.hypot(p.currentX - p.trayX, p.currentY - p.trayY) <= trayMoveThreshold) {
            p.currentX = p.trayX;
            p.currentY = p.trayY;
            this.draggedPiece = null;
            this.draw();
            return;
        }

        const leftTray = p.inTray;
        if (leftTray) p.inTray = false;

        const dx = p.currentX - p.correctX;
        const dy = p.currentY - p.correctY;
        const dist = Math.sqrt(dx * dx + dy * dy);

        if (dist < snapThreshold) {
            p.currentX = p.correctX;
            p.currentY = p.correctY;
            p.isLocked = true;
            this.placedCount++;
            this.updateProgress();

            this.playSnapSound();
            this.triggerSnapEffect(p);

            // Refill the tray if the placed piece came from it.
            if (leftTray) this.refillTrayToDefault();
        } else if (leftTray) {
            // Dragged out of the tray without locking: keep the tray stocked.
            // Wrong-dropped pieces stay loose on the board.
            this.refillTrayToDefault();
        }

        this.draggedPiece = null;
        this.updateTrayUI();
        this.draw();
    }
}

// Initialize on DOM Load
document.addEventListener('DOMContentLoaded', () => {
    window.game = new JigsawGame();
});
