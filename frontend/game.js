// ═══════════════════════════════════════════════════════════════
//  Pixel Office RPG — 2.5D Top-Down (3/4 view, MyVoiceZoo style)
// ═══════════════════════════════════════════════════════════════

const API_BASE = 'http://127.0.0.1:19100';

const CANVAS_W = 960;
const CANVAS_H = 640;

// Room playable area
const ROOM_X = 60;
const ROOM_Y = 60;
const ROOM_W = 840;
const ROOM_H = 520;

// ─── Rooms ───
const ROOMS = {
  lobby:      { id: 'lobby',      name: '大厅',       groundColor: 0x7a8a6a, wallColor: 0x9caa8c, trim: 0xb8c8a8, icon: '🏠' },
  server:     { id: 'server',     name: '服务器机房',   groundColor: 0x4a5a6a, wallColor: 0x5a6a7a, trim: 0x7a8a9a, icon: '🖥' },
};

const ADJACENCY = {
  lobby:      {},
};

const DOOR_W = 120;

// ═══════════════════════════════════════════════════════════════
class MainScene extends Phaser.Scene {
  constructor() {
    super('MainScene');
    this.currentRoom = 'lobby';
    this.agents = [];
    this.serverData = { servers: [] };
    this.transitioning = false;
    this.infoPanel = null;
    this.agentSprites = {};
    this.depthObjects = []; // all objects needing Y-sort
    this.colliders = []; // {x, y, w, h} rectangles for collision
    this.debugMode = false;
  }

  preload() {
    const charBase = 'assets/characters/Free Mini Characters 2';
    // Player = White (32x32 per frame)
    this.load.spritesheet('white_idle', `${charBase}/White/White_Idle.png`, { frameWidth: 32, frameHeight: 32 });
    this.load.spritesheet('white_run', `${charBase}/White/White_Run.png`, { frameWidth: 32, frameHeight: 32 });
    // NPC 1 = Fish
    this.load.spritesheet('fish_idle', `${charBase}/Fish/Fish_Idle.png`, { frameWidth: 32, frameHeight: 32 });
    this.load.spritesheet('fish_run', `${charBase}/Fish/Fish_Run.png`, { frameWidth: 32, frameHeight: 32 });
    // NPC 2 = Yellow
    this.load.spritesheet('yellow_idle', `${charBase}/Yellow/Yellow_Idle.png`, { frameWidth: 32, frameHeight: 32 });
    this.load.spritesheet('yellow_run', `${charBase}/Yellow/Yellow_Run.png`, { frameWidth: 32, frameHeight: 32 });

    // Office furniture (48x48 singles)
    const oBase = 'assets/office/4_Modern_Office_singles/48x48';
    const singles = {
      'plant':      98,  'plant2':     99,  'plant3':    100,
      'chair_b1':  101, 'chair_b2':   104, 'chair_o1':  107, 'chair_o2': 110,
      'keyboard':  116, 'laptop':     139, 'monitor':   130,
      'lamp':      140, 'lamp2':      142,
      'printer':   148,
      'desk_pc':   227, 'desk_pc2':   229,
      'art1':       96, 'art2':        97, 'art3':      113,
      'server1':   201, 'server2':    202, 'server3':   203,
      'sofa1':     197, 'sofa2':      198, 'sofa3':     199,
      'vending':   220,
      'tv':        215,
      'dualmon':   305,
    };
    for (const [key, num] of Object.entries(singles)) {
      this.load.image(`off_${key}`, `${oBase}/Modern_Office_Singles_48x48_${num}.png`);
    }

    // Floor background
    this.load.image('floor_bg', 'assets/floor_bg.png');
  }

  create() {
    // Animations
    this.anims.create({ key: 'player_idle', frames: this.anims.generateFrameNumbers('white_idle', { start: 0, end: 7 }), frameRate: 8, repeat: -1 });
    this.anims.create({ key: 'player_run', frames: this.anims.generateFrameNumbers('white_run', { start: 0, end: 11 }), frameRate: 12, repeat: -1 });
    this.anims.create({ key: 'fish_idle_anim', frames: this.anims.generateFrameNumbers('fish_idle', { start: 0, end: 7 }), frameRate: 8, repeat: -1 });
    this.anims.create({ key: 'fish_run_anim', frames: this.anims.generateFrameNumbers('fish_run', { start: 0, end: 11 }), frameRate: 12, repeat: -1 });
    this.anims.create({ key: 'yellow_idle_anim', frames: this.anims.generateFrameNumbers('yellow_idle', { start: 0, end: 7 }), frameRate: 8, repeat: -1 });
    this.anims.create({ key: 'yellow_run_anim', frames: this.anims.generateFrameNumbers('yellow_run', { start: 0, end: 11 }), frameRate: 12, repeat: -1 });

    // Layers
    this.groundLayer = this.add.container(0, 0).setDepth(0);
    this.wallLayer = this.add.container(0, 0).setDepth(5);
    this.mainLayer = this.add.container(0, 0).setDepth(10);
    this.uiLayer = this.add.container(0, 0).setDepth(100);

    // Player (no container — direct sprites for correct depth sorting)
    this.playerX = ROOM_X + ROOM_W / 2;
    this.playerY = ROOM_Y + ROOM_H / 2;
    this.playerShadow = this.add.ellipse(this.playerX, this.playerY + 4, 30, 10, 0x000000, 0.25);
    this.playerShadow.sortY = -99999; // shadow always behind
    this.playerBody = this.add.sprite(this.playerX, this.playerY - 16, 'white_idle', 0).setScale(3);
    this.mainLayer.add(this.playerShadow);
    this.mainLayer.add(this.playerBody);

    // Controls
    this.cursors = this.input.keyboard.createCursorKeys();
    this.wasd = this.input.keyboard.addKeys('W,A,S,D');
    this.spaceKey = this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.SPACE);
    this.debugKey = this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.G);

    // Debug overlay layer
    this.debugLayer = this.add.container(0, 0).setDepth(999);
    this.debugGfx = this.add.graphics();
    this.debugLayer.add(this.debugGfx);
    this.debugLayer.setVisible(false);

    this.drawRoom(this.currentRoom);

    // this.time.addEvent({ delay: 2000, callback: () => this.fetchAgents(), loop: true });
    this.time.addEvent({ delay: 1000, callback: () => this.fetchServerStatus(), loop: true });
    // this.fetchAgents();
    this.fetchServerStatus();
  }


  // ═══════════════════════════════════════════════════════════
  //  Draw Room
  // ═══════════════════════════════════════════════════════════
  drawRoom(roomId, fromDir) {
    this.hideGPUDetail();
    this.groundLayer.removeAll(true);
    this.wallLayer.removeAll(true);
    // Clear mainLayer except player
    const keep = [this.playerBody, this.playerShadow];
    const rem = [];
    this.mainLayer.each(c => { if (!keep.includes(c)) rem.push(c); });
    rem.forEach(c => { this.mainLayer.remove(c); c.destroy(); });

    this.currentRoom = roomId;
    const room = ROOMS[roomId];
    const adj = ADJACENCY[roomId] || {};
    this.depthObjects = [];
    this.colliders = [];

    // ─── Ground ───
    const ground = this.add.graphics();
    ground.fillStyle(room.groundColor);
    ground.fillRoundedRect(ROOM_X, ROOM_Y, ROOM_W, ROOM_H, 12);
    ground.fillStyle(0x000000, 0.04);
    for (let i = 0; i < 60; i++) {
      ground.fillCircle(ROOM_X + 20 + Math.random() * (ROOM_W - 40), ROOM_Y + 20 + Math.random() * (ROOM_H - 40), 2 + Math.random() * 3);
    }
    ground.fillStyle(0xffffff, 0.05);
    for (let i = 0; i < 20; i++) {
      ground.fillCircle(ROOM_X + 30 + Math.random() * (ROOM_W - 60), ROOM_Y + 30 + Math.random() * (ROOM_H - 60), 8 + Math.random() * 15);
    }
    this.groundLayer.add(ground);

    // ─── Walls / Borders (soft rounded edges with depth) ───
    const wallG = this.add.graphics();
    const wt = 16; // wall thickness visual

    // Wall "front face" (bottom edge has more visible face)
    // Top wall
    wallG.fillStyle(room.wallColor);
    if (!adj.up) {
      wallG.fillRoundedRect(ROOM_X - wt, ROOM_Y - wt * 2, ROOM_W + wt * 2, wt * 2, 8);
    } else {
      const doorL = ROOM_X + ROOM_W / 2 - DOOR_W / 2;
      const doorR = ROOM_X + ROOM_W / 2 + DOOR_W / 2;
      wallG.fillRoundedRect(ROOM_X - wt, ROOM_Y - wt * 2, doorL - ROOM_X + wt, wt * 2, 8);
      wallG.fillRoundedRect(doorR, ROOM_Y - wt * 2, ROOM_X + ROOM_W + wt - doorR, wt * 2, 8);
    }

    // Bottom wall (taller front face for depth)
    wallG.fillStyle(room.wallColor);
    const bwh = wt * 3; // bottom wall height (front face)
    if (!adj.down) {
      wallG.fillRoundedRect(ROOM_X - wt, ROOM_Y + ROOM_H, ROOM_W + wt * 2, bwh, 8);
      // Darker bottom face
      wallG.fillStyle(Phaser.Display.Color.IntegerToColor(room.wallColor).darken(20).color);
      wallG.fillRoundedRect(ROOM_X - wt, ROOM_Y + ROOM_H + bwh - 8, ROOM_W + wt * 2, 8, { bl: 8, br: 8, tl: 0, tr: 0 });
    } else {
      const doorL = ROOM_X + ROOM_W / 2 - DOOR_W / 2;
      const doorR = ROOM_X + ROOM_W / 2 + DOOR_W / 2;
      wallG.fillStyle(room.wallColor);
      wallG.fillRoundedRect(ROOM_X - wt, ROOM_Y + ROOM_H, doorL - ROOM_X + wt, bwh, 8);
      wallG.fillRoundedRect(doorR, ROOM_Y + ROOM_H, ROOM_X + ROOM_W + wt - doorR, bwh, 8);
    }

    // Left wall
    wallG.fillStyle(Phaser.Display.Color.IntegerToColor(room.wallColor).darken(10).color);
    if (!adj.left) {
      wallG.fillRoundedRect(ROOM_X - wt * 2, ROOM_Y - wt * 2, wt * 2, ROOM_H + wt * 2 + bwh, 8);
    } else {
      const doorT = ROOM_Y + ROOM_H / 2 - DOOR_W / 2;
      const doorB = ROOM_Y + ROOM_H / 2 + DOOR_W / 2;
      wallG.fillRoundedRect(ROOM_X - wt * 2, ROOM_Y - wt * 2, wt * 2, doorT - ROOM_Y + wt * 2, 8);
      wallG.fillRoundedRect(ROOM_X - wt * 2, doorB, wt * 2, ROOM_Y + ROOM_H + bwh - doorB, 8);
    }

    // Right wall
    wallG.fillStyle(Phaser.Display.Color.IntegerToColor(room.wallColor).darken(10).color);
    if (!adj.right) {
      wallG.fillRoundedRect(ROOM_X + ROOM_W, ROOM_Y - wt * 2, wt * 2, ROOM_H + wt * 2 + bwh, 8);
    } else {
      const doorT = ROOM_Y + ROOM_H / 2 - DOOR_W / 2;
      const doorB = ROOM_Y + ROOM_H / 2 + DOOR_W / 2;
      wallG.fillRoundedRect(ROOM_X + ROOM_W, ROOM_Y - wt * 2, wt * 2, doorT - ROOM_Y + wt * 2, 8);
      wallG.fillRoundedRect(ROOM_X + ROOM_W, doorB, wt * 2, ROOM_Y + ROOM_H + bwh - doorB, 8);
    }

    this.wallLayer.add(wallG);

    // ─── Door labels ───
    for (const [dir, target] of Object.entries(adj)) {
      let lx, ly;
      const arrow = dir === 'up' ? '↑' : dir === 'down' ? '↓' : dir === 'left' ? '←' : '→';
      switch (dir) {
        case 'up':    lx = ROOM_X + ROOM_W / 2; ly = ROOM_Y - 20; break;
        case 'down':  lx = ROOM_X + ROOM_W / 2; ly = ROOM_Y + ROOM_H + 30; break;
        case 'left':  lx = ROOM_X - 20; ly = ROOM_Y + ROOM_H / 2; break;
        case 'right': lx = ROOM_X + ROOM_W + 20; ly = ROOM_Y + ROOM_H / 2; break;
      }
      const label = this.add.text(lx, ly, `${arrow} ${ROOMS[target].name}`, {
        fontSize: '13px', color: '#ffffff', fontFamily: 'monospace',
        backgroundColor: '#00000055', padding: { x: 6, y: 3 }
      }).setOrigin(0.5).setAlpha(0.7);
      this.wallLayer.add(label);

      // Glow on door opening
      const doorGlow = this.add.graphics();
      doorGlow.fillStyle(0xffffff, 0.08);
      switch (dir) {
        case 'up':    doorGlow.fillRoundedRect(ROOM_X + ROOM_W/2 - DOOR_W/2, ROOM_Y - 6, DOOR_W, 12, 4); break;
        case 'down':  doorGlow.fillRoundedRect(ROOM_X + ROOM_W/2 - DOOR_W/2, ROOM_Y + ROOM_H - 6, DOOR_W, 12, 4); break;
        case 'left':  doorGlow.fillRoundedRect(ROOM_X - 6, ROOM_Y + ROOM_H/2 - DOOR_W/2, 12, DOOR_W, 4); break;
        case 'right': doorGlow.fillRoundedRect(ROOM_X + ROOM_W - 6, ROOM_Y + ROOM_H/2 - DOOR_W/2, 12, DOOR_W, 4); break;
      }
      this.groundLayer.add(doorGlow);
    }

    // ─── Furniture ───
    this.drawFurniture(roomId);

    // ─── Spawn ───
    if (fromDir) {
      const cx = ROOM_X + ROOM_W / 2, cy = ROOM_Y + ROOM_H / 2;
      switch (fromDir) {
        case 'up':    this.playerX = cx; this.playerY = ROOM_Y + ROOM_H - 50; break;
        case 'down':  this.playerX = cx; this.playerY = ROOM_Y + 50; break;
        case 'left':  this.playerX = ROOM_X + ROOM_W - 50; this.playerY = cy; break;
        case 'right': this.playerX = ROOM_X + 50; this.playerY = cy; break;
      }
    }

    this.drawUI();
    // this.drawAgents();
    if (roomId === 'server') this.drawServerRacks();
  }

  // ─── Furniture helper: a 2.5D box ───
  drawFurniture(roomId) {
    const S = 1.3; // sprite scale
    switch (roomId) {
      case 'lobby': {
        this.addText(ROOM_X + ROOM_W/2, ROOM_Y + 40, 'Agent Team HQ', '#ddd', '16px');

        // Single item for debugging
        this.placeSprite('off_printer', ROOM_X + ROOM_W / 2, ROOM_Y + ROOM_H / 2, S);

        // NPC: wise character in top-left
        this.placeWiseNPC(ROOM_X + 100, ROOM_Y + 140);
        this.drawGPUWall();
        break;
      }
    }
  }

  placeWiseNPC(x, y) {
    // NPC sprite (Fish character)
    this.wiseNPC = this.add.sprite(x, y - 16, 'fish_idle', 0).setScale(3);
    this.wiseNPC.sortY = y + 20;
    this.mainLayer.add(this.wiseNPC);

    // Shadow
    const shadow = this.add.ellipse(x, y + 4, 28, 10, 0x000000, 0.25);
    shadow.sortY = -99999;
    this.mainLayer.add(shadow);

    // Name tag
    const nameBg = this.add.graphics();
    nameBg.fillStyle(0x000000, 0.6);
    nameBg.fillRoundedRect(x - 24, y - 42, 48, 16, 6);
    nameBg.sortY = -99999;
    this.mainLayer.add(nameBg);
    const nameLabel = this.add.text(x, y - 34, '智者', {
      fontSize: '10px', color: '#ffd54f', fontFamily: 'monospace'
    }).setOrigin(0.5);
    nameLabel.sortY = -99999;
    this.mainLayer.add(nameLabel);

    // Dialogue state
    this.wiseNPCPos = { x, y };
    this.wiseDialogueShown = false;
    this.wiseDialogueGroup = null;

    // 10 quotes
    this.wiseQuotes = [
      '代码如水，善利万物而不争。\n写最简单的代码，解决最复杂的问题。',
      '一个 bug 修了三天，\n往往只是少了一个分号。\n人生亦如此。',
      'GPU 温度再高，\n也不及 deadline 前一天的心跳。',
      '最好的架构，\n是你离职后别人还能看懂的架构。',
      '不要过早优化，\n也不要过早放弃。',
      '训练模型如同修行：\nloss 会降，patience 要够。',
      '删掉的代码，\n才是你写过的最好的代码。',
      'OOM 不是终点，\n而是让你学会珍惜显存的起点。',
      '今天的 TODO，\n是明天的 tech debt。\n后天的 legacy。',
      '最可怕的不是 bug，\n而是没有 test 的 feature。',
    ];
  }

  updateWiseNPC(px, py) {
    if (!this.wiseNPCPos) return;
    const dist = Phaser.Math.Distance.Between(px, py, this.wiseNPCPos.x, this.wiseNPCPos.y);

    // NPC faces player when close
    if (dist < 120 && this.wiseNPC) {
      this.wiseNPC.setFlipX(px < this.wiseNPCPos.x);
    }

    if (dist < 80 && !this.wiseDialogueShown) {
      this.showWiseDialogue();
      this.wiseDialogueShown = true;
    } else if (dist >= 120 && this.wiseDialogueShown) {
      this.hideWiseDialogue();
      this.wiseDialogueShown = false;
    }
  }

  // ═══════════════════════════════════════════════════════════
  //  GPU Wall — right side of lobby
  // ═══════════════════════════════════════════════════════════
  drawGPUWall() {
    this.gpuWall = {};
    const CELL = 7;            // cell pixel size
    const GAP = 0;             // no gap — cells touch, border creates separation
    const STEP = CELL + GAP;   // 7px per cell
    const COLS = 13;           // [frame, mem×5, sep, utl×5, frame]
    const BORDER = 0x1a1a1a;
    const FRAME = 0x3a3a3a;
    const EMPTY = 0x444444;

    const cfgs = [
      { id: 'srv-1', label: 'Srv-1 (A5000)', n: 8 },
      { id: 'srv-2', label: 'Srv-2 (A6000)', n: 8 },
      { id: 'srv-3', label: 'Srv-3 (PRO6000)', n: 4 },
    ];
    const gridW = COLS * STEP - GAP;    // 103px
    const wallX = 800 - gridW / 2;      // centered at x=800
    let curY = 180;

    // Pre-calculate total height for cabinet decoration
    let totalH = 0;
    for (const cfg of cfgs) {
      totalH += (cfg.n + 2) * STEP - GAP + 42;
    }
    totalH -= 42; // last grid has no trailing gap
    this.drawGPUWallCabinet(wallX, curY, gridW, totalH, cfgs);

    for (const cfg of cfgs) {
      const rows = cfg.n + 2;           // +2 for top/bottom frame rows
      const gridH = rows * STEP - GAP;
      const entry = { gpuRows: [] };

      // ── Label (line 1) + stats (line 2) stacked above grid ──
      entry.statsText = this.add.text(wallX, curY - 4, '', {
        fontSize: '10px', color: '#aaaaaa', fontFamily: 'monospace',
        backgroundColor: '#000000aa', padding: { x: 4, y: 2 }
      }).setOrigin(0, 1);
      entry.statsText.sortY = -99999;
      this.mainLayer.add(entry.statsText);

      entry.nameLabel = this.add.text(wallX, curY - 18, cfg.label, {
        fontSize: '10px', color: '#ffffff', fontFamily: 'monospace',
        backgroundColor: '#000000aa', padding: { x: 4, y: 2 }
      }).setOrigin(0, 1);
      entry.nameLabel.sortY = -99999;
      this.mainLayer.add(entry.nameLabel);

      // ── Static grid: borders + frame cells ──
      const gfx = this.add.graphics();
      gfx.sortY = curY + gridH;
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < COLS; c++) {
          const cx = wallX + c * STEP;
          const cy = curY + r * STEP;
          const isFrame = (r === 0 || r === rows - 1 || c === 0 || c === 6 || c === 12);
          // 1px border + fill
          gfx.fillStyle(BORDER);
          gfx.fillRect(cx, cy, CELL, CELL);
          gfx.fillStyle(isFrame ? FRAME : EMPTY);
          gfx.fillRect(cx + 1, cy + 1, CELL - 2, CELL - 2);
        }
      }
      this.mainLayer.add(gfx);
      this.depthObjects.push(gfx);

      // ── Dynamic data cells (Rectangle game objects) ──
      for (let r = 1; r <= cfg.n; r++) {
        const rowCells = { mem: [], utl: [] };
        for (const c of [1, 2, 3, 4, 5, 7, 8, 9, 10, 11]) {
          const cx = wallX + c * STEP + 1;      // +1 to sit inside border
          const cy = curY + r * STEP + 1;
          const rect = this.add.rectangle(
            cx + (CELL - 2) / 2, cy + (CELL - 2) / 2,
            CELL - 2, CELL - 2, EMPTY
          );
          rect.sortY = curY + gridH;
          this.mainLayer.add(rect);
          if (c <= 5) rowCells.mem.push(rect);
          else rowCells.utl.push(rect);
        }
        entry.gpuRows.push(rowCells);
      }

      // ── LED next to label ──
      entry.led = this.add.circle(wallX - 8, curY + 4, 3, 0x4caf50);
      entry.led.sortY = -99999;
      this.mainLayer.add(entry.led);
      this.tweens.add({ targets: entry.led, alpha: { from: 1, to: 0.3 }, duration: 800, yoyo: true, repeat: -1 });

      // ── Collision box (lower half of grid) ──
      const collH = gridH * 0.5;
      this.colliders.push({ x: wallX - 2, y: curY + gridH - collH - 2, w: gridW + 4, h: collH + 4 });

      // ── Store for interaction ──
      entry.x = wallX + gridW / 2;
      entry.y = curY + gridH / 2;
      entry._tempTween = null;
      this.gpuWall[cfg.id] = entry;

      curY += gridH + 42;   // gap between racks (room for 2-line label)
    }

    this.time.addEvent({ delay: 300, callback: () => this.flickerGPUCells(), loop: true });
    this.time.addEvent({
      delay: 200,
      callback: () => {
        if (!this._cabinetNetDots) return;
        for (const dot of this._cabinetNetDots) {
          dot.setFillStyle(Math.random() < 0.2 ? 0x4fc3f7 : 0x333333);
        }
      },
      loop: true,
    });
    this.updateGPUWall();
  }

  // ─── GPU Wall cabinet decoration (static frame) ───
  drawGPUWallCabinet(wallX, startY, gridW, totalH, cfgs) {
    const STEP = 7;
    const PAD = 16;
    const cabX = wallX - PAD;
    const cabY = startY - 32;
    const cabW = gridW + PAD * 2;
    const cabH = totalH + 32 + 20;
    const gfx = this.add.graphics();
    gfx.sortY = -199999;

    // 1. Backplate
    gfx.fillStyle(0x1c1f26);
    gfx.fillRect(cabX, cabY, cabW, cabH);
    gfx.lineStyle(2, 0x3a3e48);
    gfx.strokeRect(cabX, cabY, cabW, cabH);

    // Corner screws (3×3)
    for (const [sx, sy] of [
      [cabX + 4, cabY + 4], [cabX + cabW - 7, cabY + 4],
      [cabX + 4, cabY + cabH - 7], [cabX + cabW - 7, cabY + cabH - 7],
    ]) {
      gfx.fillStyle(0x666666);
      gfx.fillRect(sx, sy, 3, 3);
      gfx.fillStyle(0x888888);
      gfx.fillRect(sx + 1, sy + 1, 1, 1);
    }

    // 2. Side Rails
    const railW = 3;
    gfx.fillStyle(0x4a4e58);
    gfx.fillRect(cabX + 1, cabY, railW, cabH);
    gfx.fillRect(cabX + cabW - railW - 1, cabY, railW, cabH);
    gfx.fillStyle(0x5a5e68);
    gfx.fillRect(cabX + 1 + railW, cabY, 1, cabH);
    gfx.fillRect(cabX + cabW - railW - 2, cabY, 1, cabH);

    // Rail screw dots every ~35px
    for (let y = cabY + 10; y < cabY + cabH - 5; y += 35) {
      gfx.fillStyle(0x777777);
      gfx.fillRect(cabX + 2, y, 2, 2);
      gfx.fillRect(cabX + cabW - 4, y, 2, 2);
    }

    // 3. Rack Mount Ears
    let earY = startY;
    for (const cfg of cfgs) {
      const gridH = (cfg.n + 2) * STEP;
      gfx.fillStyle(0x4a4e58);
      gfx.fillRect(cabX + railW + 1, earY, 6, 1);
      gfx.fillRect(cabX + cabW - railW - 7, earY, 6, 1);
      gfx.fillRect(cabX + railW + 1, earY + gridH - 1, 6, 1);
      gfx.fillRect(cabX + cabW - railW - 7, earY + gridH - 1, 6, 1);
      earY += gridH + 42;
    }

    // 4. Dividers between grids (dashed lines)
    gfx.fillStyle(0x333640);
    earY = startY;
    for (let i = 0; i < cfgs.length - 1; i++) {
      const gridH = (cfgs[i].n + 2) * STEP;
      earY += gridH;
      const divY = earY + 21;
      for (let dx = cabX + PAD; dx < cabX + cabW - PAD; dx += 6) {
        gfx.fillRect(dx, divY, 3, 1);
      }
      earY += 42;
    }

    // 5. Header Bar
    const headerH = 14;
    gfx.fillStyle(0x252830);
    gfx.fillRect(cabX, cabY, cabW, headerH);
    gfx.fillStyle(0x4fc3f7);
    gfx.fillRect(cabX, cabY + headerH - 1, cabW, 1);

    const headerText = this.add.text(cabX + cabW / 2, cabY + headerH / 2, 'GPU CLUSTER', {
      fontSize: '8px', color: '#5588aa', fontFamily: 'monospace',
    }).setOrigin(0.5, 0.5);
    headerText.sortY = -199999;
    this.mainLayer.add(headerText);
    this.depthObjects.push(headerText);

    // 6. Bottom Panel
    const botH = 12;
    const botY = cabY + cabH - botH;
    gfx.fillStyle(0x252830);
    gfx.fillRect(cabX, botY, cabW, botH);

    // Vent pattern (left half)
    for (let vx = cabX + 6; vx < cabX + cabW / 2; vx += 4) {
      for (let vy = botY + 2; vy < botY + botH - 2; vy += 4) {
        gfx.fillStyle(0x2a2d35);
        gfx.fillRect(vx, vy, 2, 2);
      }
    }

    // Power LEDs — green (static) + amber (blinking)
    gfx.fillStyle(0x4caf50);
    gfx.fillCircle(cabX + cabW - 18, botY + botH / 2, 2);

    const amberLed = this.add.circle(cabX + cabW - 10, botY + botH / 2, 2, 0xffa726);
    amberLed.sortY = -199999;
    this.mainLayer.add(amberLed);
    this.depthObjects.push(amberLed);
    this.tweens.add({ targets: amberLed, alpha: { from: 1, to: 0.2 }, duration: 1500, yoyo: true, repeat: -1 });

    // 7. Network Activity Strip (below cabinet)
    const netY = cabY + cabH + 6;
    const netDots = [];
    const dotSpacing = 8;
    const dotsStartX = cabX + (cabW - 8 * dotSpacing) / 2;
    for (let i = 0; i < 8; i++) {
      const dot = this.add.circle(dotsStartX + i * dotSpacing + 1, netY, 1.5, 0x333333);
      dot.sortY = -199999;
      this.mainLayer.add(dot);
      this.depthObjects.push(dot);
      netDots.push(dot);
    }
    this._cabinetNetDots = netDots;

    this.mainLayer.add(gfx);
    this.depthObjects.push(gfx);
  }

  updateGPUWall() {
    if (!this.gpuWall) return;
    const servers = this.serverData.servers || [];
    const EMPTY = 0x444444;
    // nvitop-style: entire bar is ONE color based on severity
    const barColor = (pct) => pct >= 80 ? 0xef5350 : pct >= 60 ? 0xffa726 : pct >= 40 ? 0xfdd835 : 0x4caf50;

    for (const srv of servers) {
      const entry = this.gpuWall[srv.id];
      if (!entry) continue;
      const gpus = srv.gpus || [];

      for (let i = 0; i < entry.gpuRows.length && i < gpus.length; i++) {
        const gpu = gpus[i];
        const row = entry.gpuRows[i];

        // Memory bar: uniform color, length = percentage
        const memPct = gpu.mem_used / gpu.mem_total * 100;
        const memLit = Math.min(5, Math.ceil(memPct / 20));
        const memC = barColor(memPct);
        for (let c = 0; c < 5; c++) {
          row.mem[c].setFillStyle(c < memLit ? memC : EMPTY);
        }

        // Utilization bar: uniform color, length = percentage
        const utlLit = Math.min(5, Math.ceil(gpu.util / 20));
        const utlC = barColor(gpu.util);
        for (let c = 0; c < 5; c++) {
          row.utl[c].setFillStyle(c < utlLit ? utlC : EMPTY);
        }
      }

      // Stats: temp + ping → right of label
      const n = gpus.length;
      if (n > 0) {
        const avgTemp = Math.round(gpus.reduce((s, g) => s + g.temp, 0) / n);
        const ping = srv.ping != null ? srv.ping : '--';
        const tempColor = avgTemp >= 80 ? '#ef5350' : avgTemp >= 70 ? '#ffd54f' : '#4caf50';
        entry.statsText.setText(`${avgTemp}\u00B0C ${ping}ms`);
        entry.statsText.setColor(tempColor);
        if (avgTemp >= 80 && !entry._tempTween) {
          entry._tempTween = this.tweens.add({ targets: entry.statsText, alpha: { from: 1, to: 0.3 }, duration: 500, yoyo: true, repeat: -1 });
        } else if (avgTemp < 80 && entry._tempTween) {
          entry._tempTween.stop();
          entry.statsText.setAlpha(1);
          entry._tempTween = null;
        }
      }

      // LED
      const ledColors = { normal: 0x4caf50, busy: 0xffd54f, error: 0xef5350, offline: 0x666666 };
      entry.led.setFillStyle(ledColors[srv.status] || 0x4caf50);
    }
    this.refreshGPUDetail();
  }

  flickerGPUCells() {
    if (!this.gpuWall || this.currentRoom !== 'lobby') return;
    for (const entry of Object.values(this.gpuWall)) {
      for (const row of entry.gpuRows) {
        for (const cell of [...row.mem, ...row.utl]) {
          if (cell.fillColor !== 0x444444 && Math.random() < 0.08) {
            this.tweens.add({ targets: cell, alpha: { from: 0.5, to: 1 }, duration: 150 });
          }
        }
      }
    }
  }

  // ─── GPU detail panel (proximity-triggered) ───
  updateGPUWallProximity(px, py) {
    if (!this.gpuWall || this.currentRoom !== 'lobby') {
      this.hideGPUDetail();
      return;
    }
    let closest = null;
    let closestDist = 60;
    for (const [id, entry] of Object.entries(this.gpuWall)) {
      const d = Phaser.Math.Distance.Between(px, py, entry.x, entry.y);
      if (d < closestDist) { closestDist = d; closest = id; }
    }
    if (closest && closest !== this._gpuDetailId) {
      this.showGPUDetail(closest);
    } else if (!closest && this._gpuDetailId) {
      this.hideGPUDetail();
    }
  }

  showGPUDetail(serverId) {
    this.hideGPUDetail();
    this._gpuDetailId = serverId;
    this.refreshGPUDetail();
  }

  refreshGPUDetail() {
    if (!this._gpuDetailId) return;
    const entry = this.gpuWall[this._gpuDetailId];
    const srv = (this.serverData.servers || []).find(s => s.id === this._gpuDetailId);
    if (!entry || !srv) return;

    const gpus = srv.gpus || [];
    const lines = gpus.map(g => {
      const memG = `${Math.round(g.mem_used / 1024)}/${Math.round(g.mem_total / 1024)}G`;
      return `#${String(g.index).padStart(2)} ${String(g.util).padStart(3)}% ${memG.padStart(8)} ${g.temp}\u00B0C`;
    });
    const content = lines.join('\n');

    // If text already exists, just update content
    if (this._gpuDetailText) {
      this._gpuDetailText.setText(content);
      return;
    }

    // Create new panel
    const padX = 8, padY = 6;
    const text = this.add.text(0, 0, content, {
      fontSize: '9px', color: '#88ccff', fontFamily: 'monospace', lineSpacing: 3
    }).setDepth(201);
    const bgW = text.width + padX * 2;
    const bgH = text.height + padY * 2;
    const bx = entry.x - 48 - bgW;
    const by = entry.y - bgH / 2;

    const bg = this.add.graphics().setDepth(200);
    bg.fillStyle(0x0d1117, 0.92);
    bg.fillRoundedRect(bx, by, bgW, bgH, 6);
    bg.lineStyle(1, 0x4fc3f7, 0.5);
    bg.strokeRoundedRect(bx, by, bgW, bgH, 6);

    text.setPosition(bx + padX, by + padY);

    this._gpuDetailGroup = [bg, text];
    this._gpuDetailText = text;
  }

  hideGPUDetail() {
    if (this._gpuDetailGroup) {
      this._gpuDetailGroup.forEach(o => o.destroy());
      this._gpuDetailGroup = null;
    }
    this._gpuDetailId = null;
    this._gpuDetailText = null;
  }

  addChatBubble(who, text) {
    const history = document.getElementById('chat-history');
    const div = document.createElement('div');
    div.className = 'chat-msg ' + who;
    const bubble = document.createElement('span');
    bubble.className = 'bubble';
    bubble.textContent = text;
    div.appendChild(bubble);
    history.appendChild(div);
    history.scrollTop = history.scrollHeight;
  }

  openChat() {
    this.chatOpen = true;
    const overlay = document.getElementById('chat-overlay');
    const history = document.getElementById('chat-history');

    overlay.style.display = 'block';

    // Only add greeting on first open
    if (!this._chatInited) {
      history.innerHTML = '';
      this.addChatBubble('system', '你走近了智者...');
      this.addChatBubble('npc', '有什么想问的？');
      this._chatInited = true;
    }

    this.input.keyboard.enabled = false;

    if (this._chatCleanup) this._chatCleanup();

    const inputEl = document.getElementById('chat-input');
    const sendBtn = document.getElementById('chat-send');
    inputEl.value = '';
    inputEl.focus();

    const self = this;
    let sending = false;

    const sendMessage = () => {
      const msg = inputEl.value.trim();
      if (!msg || sending) return;
      sending = true;
      inputEl.value = '';

      self.addChatBubble('user', msg);
      self.addChatBubble('system', '智者正在思考...');

      fetch(`${API_BASE}/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: msg })
      })
      .then(r => r.json())
      .then(data => {
        // Remove "thinking" message
        const msgs = document.getElementById('chat-history');
        const last = msgs.lastElementChild;
        if (last && last.classList.contains('system')) last.remove();

        self.addChatBubble('npc', data.reply);
        self.hideWiseDialogue();
        self.showWiseDialogueText(data.reply);
        sending = false;
      })
      .catch(() => {
        const msgs = document.getElementById('chat-history');
        const last = msgs.lastElementChild;
        if (last && last.classList.contains('system')) last.remove();
        self.addChatBubble('npc', '（智者似乎走神了...）');
        sending = false;
      });
    };

    const onKey = (e) => {
      if (e.key === 'Enter') sendMessage();
      if (e.key === 'Escape') self.closeChat();
      e.stopPropagation();
    };

    const onClick = () => sendMessage();

    inputEl.addEventListener('keydown', onKey);
    sendBtn.addEventListener('click', onClick);

    this._chatCleanup = () => {
      inputEl.removeEventListener('keydown', onKey);
      sendBtn.removeEventListener('click', onClick);
    };
  }

  closeChat() {
    this.chatOpen = false;
    document.getElementById('chat-overlay').style.display = 'none';
    this.input.keyboard.enabled = true;
  }

  showWiseDialogueText(text) {
    this.hideWiseDialogue();
    const nx = this.wiseNPCPos.x;
    const ny = this.wiseNPCPos.y;

    this.wiseDialogueGroup = [];

    // Truncate for bubble display — max 40 chars, full text in chat panel
    const maxChars = 40;
    const displayText = text.length > maxChars ? text.substring(0, maxChars) + '...' : text;

    const maxW = 200;
    const t = this.add.text(0, 0, displayText, {
      fontSize: '11px', color: '#333333', fontFamily: 'sans-serif',
      lineSpacing: 5, wordWrap: { width: maxW, useAdvancedWrap: true }
    });
    const textW = Math.min(t.width, maxW);
    const textH = t.height;

    const padX = 12, padY = 8;
    const bubbleW = textW + padX * 2;
    const bubbleH = textH + padY * 2;
    const bx = nx + 40;
    const by = ny - bubbleH - 30;

    t.setPosition(bx + padX, by + padY);
    t.setDepth(10000);
    this.wiseDialogueGroup.push(t);

    const bg = this.add.graphics();
    bg.fillStyle(0xffffff, 0.95);
    bg.fillRoundedRect(bx, by, bubbleW, bubbleH, 10);
    bg.lineStyle(2, 0x8d6e63, 0.5);
    bg.strokeRoundedRect(bx, by, bubbleW, bubbleH, 10);
    bg.fillStyle(0xffffff, 0.95);
    bg.fillTriangle(bx + 10, by + bubbleH, bx + 20, by + bubbleH, bx + 6, by + bubbleH + 10);
    bg.setDepth(9999);
    this.wiseDialogueGroup.push(bg);
  }

  showWiseDialogue() {
    const quote = this.wiseQuotes[Math.floor(Math.random() * this.wiseQuotes.length)];
    this.showWiseDialogueText(quote);
  }

  hideWiseDialogue() {
    if (this.wiseDialogueGroup) {
      this.wiseDialogueGroup.forEach(obj => obj.destroy());
      this.wiseDialogueGroup = null;
    }
  }

  // Scan texture to find non-transparent pixel bounding box (cached)
  getContentBounds(key) {
    if (!this._contentBoundsCache) this._contentBoundsCache = {};
    if (this._contentBoundsCache[key]) return this._contentBoundsCache[key];

    const tex = this.textures.get(key);
    const src = tex.getSourceImage();
    const canvas = document.createElement('canvas');
    canvas.width = src.width;
    canvas.height = src.height;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(src, 0, 0);
    const imgData = ctx.getImageData(0, 0, src.width, src.height);
    const data = imgData.data;

    let minX = src.width, maxX = 0, minY = src.height, maxY = 0;
    for (let py = 0; py < src.height; py++) {
      for (let px = 0; px < src.width; px++) {
        const alpha = data[(py * src.width + px) * 4 + 3];
        if (alpha > 10) {
          if (px < minX) minX = px;
          if (px > maxX) maxX = px;
          if (py < minY) minY = py;
          if (py > maxY) maxY = py;
        }
      }
    }
    const bounds = {
      x: minX, y: minY,
      w: maxX - minX + 1, h: maxY - minY + 1,
      imgW: src.width, imgH: src.height
    };
    this._contentBoundsCache[key] = bounds;
    return bounds;
  }

  placeSprite(key, x, y, scale, noCollide) {
    const sc = scale || 1;
    const s = this.add.sprite(x, y, key).setScale(sc).setOrigin(0.5, 1);
    this.mainLayer.add(s);
    this.depthObjects.push(s);

    // Compute content bounds for both sortY and collision
    const b = this.getContentBounds(key);
    const worldContentX = x - (b.imgW * sc / 2) + (b.x * sc);
    const worldContentY = y - (b.imgH * sc) + (b.y * sc);
    const worldContentW = b.w * sc;
    const worldContentH = b.h * sc;
    const contentBottom = worldContentY + worldContentH;

    // Sort by actual content bottom, not image bottom
    s.sortY = contentBottom;

    if (!noCollide) {
      const collH = worldContentH * 0.5;
      this.colliders.push({
        x: worldContentX,
        y: contentBottom - collH,
        w: worldContentW,
        h: collH
      });
    }
    return s;
  }

  addText(x, y, text, color, size) {
    const t = this.add.text(x, y, text, {
      fontSize: size || '12px', color: color || '#aaa', fontFamily: 'monospace'
    }).setOrigin(0.5);
    t.sortY = -9999;
    this.mainLayer.add(t);
  }

  // ─── Server racks ───
  drawServerRacks() {
    const servers = this.serverData.servers || [];
    const rackKeys = ['off_server1', 'off_server2', 'off_server3'];
    servers.forEach((srv, i) => {
      const x = ROOM_X + 120 + (i % 4) * 180;
      const y = i < 4 ? ROOM_Y + 220 : ROOM_Y + 420;

      // Use real server rack sprite
      const rackKey = rackKeys[i % rackKeys.length];
      const rackScale = 1.8;
      const rack = this.add.sprite(x, y, rackKey).setScale(rackScale).setOrigin(0.5, 1);
      rack.sortY = y;
      rack.setInteractive();
      rack.serverInfo = srv;
      rack.setData('type', 'server');
      this.mainLayer.add(rack);
      this.depthObjects.push(rack);
      // Collision box from content bounds
      const rb = this.getContentBounds(rackKey);
      const rwcX = x - (rb.imgW * rackScale / 2) + (rb.x * rackScale);
      const rwcY = y - (rb.imgH * rackScale) + (rb.y * rackScale);
      const rwcW = rb.w * rackScale;
      const rwcH = rb.h * rackScale;
      const rcH = rwcH * 0.5;
      this.colliders.push({ x: rwcX, y: rwcY + rwcH - rcH, w: rwcW, h: rcH });

      // GPU utilization bar overlay
      const gpus = srv.gpus || [];
      const totalGpus = gpus.length;
      const usedGpus = gpus.filter(g => g.util > 10).length;
      const pct = totalGpus > 0 ? usedGpus / totalGpus : 0;
      const barW = 50;
      const barY = y + 8;
      const barBg = this.add.rectangle(x, barY, barW, 6, 0x333333);
      barBg.sortY = y + 1;
      this.mainLayer.add(barBg);
      if (pct > 0) {
        const fillColor = pct > 0.9 ? 0xef5350 : pct > 0.6 ? 0xffd54f : 0x4caf50;
        const fill = this.add.rectangle(x - barW/2 + (pct*barW)/2, barY, pct * barW, 6, fillColor);
        fill.sortY = y + 1;
        this.mainLayer.add(fill);
      }

      // Name & model
      const rackH = rack.height * rackScale;
      const nameT = this.add.text(x, y - rackH - 8, srv.name, {
        fontSize: '11px', color: '#ffffff', fontFamily: 'monospace', fontStyle: 'bold',
        backgroundColor: '#00000088', padding: { x: 4, y: 2 }
      }).setOrigin(0.5);
      nameT.sortY = y;
      this.mainLayer.add(nameT);

      const modelT = this.add.text(x, y - rackH + 6, srv.gpu_model, {
        fontSize: '8px', color: '#999', fontFamily: 'monospace'
      }).setOrigin(0.5);
      modelT.sortY = y;
      this.mainLayer.add(modelT);

      // GPU count + temp below bar
      const avgTemp = totalGpus > 0 ? Math.round(gpus.reduce((s, g) => s + g.temp, 0) / totalGpus) : 0;
      const tempColor = avgTemp >= 80 ? '#ef5350' : avgTemp >= 70 ? '#ffd54f' : '#4caf50';

      const info = this.add.text(x, y + 20, `${usedGpus}/${totalGpus} GPU  ${avgTemp}°C`, {
        fontSize: '9px', color: tempColor, fontFamily: 'monospace'
      }).setOrigin(0.5);
      info.sortY = y + 1;
      this.mainLayer.add(info);

      // Status dot
      const statusColors = { normal: 0x4caf50, busy: 0xffd54f, error: 0xef5350, offline: 0x666666 };
      const dot = this.add.circle(x + rackCW/2 + 4, y - rackH - 6, 4, statusColors[srv.status] || 0x666666);
      this.tweens.add({ targets: dot, alpha: 0.3, duration: 600, yoyo: true, repeat: -1 });
      dot.sortY = y;
      this.mainLayer.add(dot);
    });
  }

  // ─── Agent NPCs ───
  drawAgents() {
    // Remove old NPCs
    const keep = [this.playerBody, this.playerShadow];
    const toRemove = [];
    this.mainLayer.each(c => {
      if (c._isNPC) toRemove.push(c);
    });
    toRemove.forEach(c => { this.mainLayer.remove(c); c.destroy(); });
    this.agentSprites = {};

    const roomAgents = this.agents.filter(a => (a.room || 'lobby') === this.currentRoom);

    roomAgents.forEach((agent, i) => {
      const ax = ROOM_X + 150 + (i % 4) * 160;
      const ay = ROOM_Y + 250 + Math.floor(i / 4) * 100;

      const container = this.add.container(ax, ay);
      container._isNPC = true;
      container.sortY = ay;

      // Shadow
      const shadow = this.add.ellipse(0, 0, 28, 10, 0x000000, 0.25);
      container.add(shadow);

      // Character sprite — alternate Fish and Yellow for NPCs
      const npcType = i % 2 === 0 ? 'fish' : 'yellow';
      const animKey = npcType + '_idle_anim';
      const sprite = this.add.sprite(0, -20, npcType + '_idle').setScale(3);
      sprite.play(animKey);
      container.add(sprite);


      // Name tag (bubble style)
      const nameBg = this.add.graphics();
      const nameText = agent.name || agent.id;
      const nameW = nameText.length * 7 + 12;
      nameBg.fillStyle(0x000000, 0.6);
      nameBg.fillRoundedRect(-nameW/2, -50, nameW, 16, 6);
      container.add(nameBg);
      const nameLabel = this.add.text(0, -42, nameText, {
        fontSize: '9px', color: '#ffffff', fontFamily: 'monospace'
      }).setOrigin(0.5);
      container.add(nameLabel);

      // Detail bubble
      const detail = agent.detail || agent.state || '';
      if (detail) {
        const detailW = Math.min(detail.length * 6 + 12, 120);
        const detBg = this.add.graphics();
        detBg.fillStyle(0x333333, 0.7);
        detBg.fillRoundedRect(-detailW/2, -68, detailW, 14, 5);
        // Little triangle
        detBg.fillStyle(0x333333, 0.7);
        detBg.fillTriangle(0, -54, -4, -54, 0, -50);
        container.add(detBg);
        const detLabel = this.add.text(0, -61, detail, {
          fontSize: '7px', color: '#ccc', fontFamily: 'monospace'
        }).setOrigin(0.5);
        container.add(detLabel);
      }

      this.mainLayer.add(container);
      this.depthObjects.push(container);

      container.agentInfo = agent;
      container.npcX = ax;
      container.npcY = ay;
      this.agentSprites[agent.id] = container;
    });
  }

  // ─── UI ───
  drawUI() {
    this.uiLayer.removeAll(true);
    const room = ROOMS[this.currentRoom];

    // Room label (top left, styled)
    const labelBg = this.add.graphics();
    labelBg.fillStyle(0x000000, 0.5);
    labelBg.fillRoundedRect(12, 8, 180, 36, 10);
    this.uiLayer.add(labelBg);
    const label = this.add.text(22, 16, `${room.icon}  ${room.name}`, {
      fontSize: '18px', color: '#ffffff', fontFamily: 'monospace'
    });
    this.uiLayer.add(label);

    // Minimap (top right)
    const mapX = CANVAS_W - 160, mapY = 10;
    const cellW = 34, cellH = 26;

    const mapBg = this.add.graphics();
    mapBg.fillStyle(0x000000, 0.5);
    mapBg.fillRoundedRect(mapX - 8, mapY - 4, 155, 110, 10);
    this.uiLayer.add(mapBg);

    const layout = {
      lobby:      { gx: 0, gy: 0 },
      server:     { gx: 0, gy: 1 },
    };

    for (const [id, pos] of Object.entries(layout)) {
      const rx = mapX + pos.gx * (cellW + 6);
      const ry = mapY + pos.gy * (cellH + 6);
      const isCurrent = id === this.currentRoom;

      const cellBg = this.add.graphics();
      cellBg.fillStyle(isCurrent ? 0x4fc3f7 : 0x555555, isCurrent ? 0.7 : 0.3);
      cellBg.fillRoundedRect(rx, ry, cellW, cellH, 5);
      if (isCurrent) { cellBg.lineStyle(2, 0x4fc3f7, 0.8); cellBg.strokeRoundedRect(rx, ry, cellW, cellH, 5); }
      this.uiLayer.add(cellBg);

      const icon = this.add.text(rx + cellW/2, ry + cellH/2, ROOMS[id].icon, {
        fontSize: '12px'
      }).setOrigin(0.5);
      this.uiLayer.add(icon);
    }

    // Agent dots on minimap
    this.agents.forEach(agent => {
      const agentRoom = agent.room || 'lobby';
      const pos = layout[agentRoom];
      if (!pos) return;
      const rx = mapX + pos.gx * (cellW + 6);
      const ry = mapY + pos.gy * (cellH + 6);
      const dot = this.add.circle(
        rx + 6 + Math.random() * (cellW - 12),
        ry + 6 + Math.random() * (cellH - 12),
        2.5, 0xff8a65
      );
      this.uiLayer.add(dot);
    });

    // Controls hint
    const hint = this.add.text(CANVAS_W / 2, CANVAS_H - 16, 'WASD 移动  |  SPACE 交互', {
      fontSize: '11px', color: '#555', fontFamily: 'monospace'
    }).setOrigin(0.5);
    this.uiLayer.add(hint);
  }

  // ─── Info panel ───
  showInfoPanel(data) {
    this.hideInfoPanel();
    this.infoPanel = this.add.container(0, 0).setDepth(500);

    const overlay = this.add.rectangle(CANVAS_W/2, CANVAS_H/2, CANVAS_W, CANVAS_H, 0x000000, 0.5);
    overlay.setInteractive();
    this.infoPanel.add(overlay);

    let content = '';
    let fontSize = '12px';
    let fontColor = '#ffffff';
    let panelW = 340, panelH = 240;

    if (data.type === 'agent') {
      const a = data.info;
      content = `${a.name || a.id}\n\n\u72B6\u6001: ${a.state}\n\u8BE6\u60C5: ${a.detail || '-'}\n\u66F4\u65B0: ${a.updated_at || '-'}`;
    } else if (data.type === 'server') {
      const srv = data.info;
      const gpus = srv.gpus || [];
      fontSize = '9px';
      fontColor = '#88ccff';
      panelW = 440;
      panelH = Math.max(200, 90 + gpus.length * 14);

      let lines = [
        `  ${srv.name} (${srv.gpu_model})  \u2502  ${srv.status.toUpperCase()}`,
        '',
        ' GPU  Util           Mem            Temp  Process',
        ' \u2500\u2500\u2500  \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500  \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500  \u2500\u2500\u2500\u2500  \u2500\u2500\u2500\u2500\u2500\u2500\u2500',
      ];
      gpus.forEach(g => {
        const utilBar = '\u2588'.repeat(Math.round(g.util / 10)) + '\u2591'.repeat(10 - Math.round(g.util / 10));
        const memPct = Math.round(g.mem_used / g.mem_total * 100);
        const memGB = `${(g.mem_used / 1024).toFixed(0)}/${(g.mem_total / 1024).toFixed(0)}G`;
        lines.push(` #${String(g.index).padStart(2)}  ${utilBar} ${String(g.util).padStart(3)}%  ${memGB.padStart(10)} ${String(memPct).padStart(3)}%  ${String(g.temp).padStart(3)}\u00B0C  ${g.process || '-'}`);
      });
      content = lines.join('\n');
    }

    const bg = this.add.graphics();
    bg.fillStyle(0x0d1117, 0.95);
    bg.fillRoundedRect(CANVAS_W/2 - panelW/2, CANVAS_H/2 - panelH/2, panelW, panelH, 12);
    bg.lineStyle(2, 0x4fc3f7);
    bg.strokeRoundedRect(CANVAS_W/2 - panelW/2, CANVAS_H/2 - panelH/2, panelW, panelH, 12);
    this.infoPanel.add(bg);

    const text = this.add.text(CANVAS_W/2 - panelW/2 + 16, CANVAS_H/2 - panelH/2 + 16, content, {
      fontSize, color: fontColor,
      fontFamily: 'monospace', lineSpacing: 4
    });
    this.infoPanel.add(text);

    const hint = this.add.text(CANVAS_W/2, CANVAS_H/2 + panelH/2 - 20, '\u6309 SPACE \u5173\u95ED', {
      fontSize: '10px', color: '#666', fontFamily: 'monospace'
    }).setOrigin(0.5);
    this.infoPanel.add(hint);
  }

  hideInfoPanel() {
    if (this.infoPanel) { this.infoPanel.removeAll(true); this.infoPanel.destroy(); this.infoPanel = null; }
  }

  // ─── API ───
  fetchAgents() {
    fetch(`${API_BASE}/agents`).then(r => r.json()).then(data => {
      const newJson = JSON.stringify(data);
      if (newJson !== this._lastAgentJson) {
        this._lastAgentJson = newJson;
        this.agents = data;
        // this.drawAgents();
        this.drawUI();
      }
    }).catch(() => {});
  }

  fetchServerStatus() {
    fetch(`${API_BASE}/server-status`).then(r => r.json()).then(data => {
      const newJson = JSON.stringify(data);
      if (newJson !== this._lastServerJson) {
        this._lastServerJson = newJson;
        this.serverData = data;
        if (this.currentRoom === 'server') this.drawServerRacks();
        if (this.currentRoom === 'lobby') this.updateGPUWall();
      }
    }).catch(() => {});
  }

  // ═══════════════════════════════════════════════════════════
  //  Update
  // ═══════════════════════════════════════════════════════════
  update() {
    if (this.transitioning) return;

    if (this.chatOpen) return; // chat is open, game paused

    if (this.infoPanel) {
      if (Phaser.Input.Keyboard.JustDown(this.spaceKey)) this.hideInfoPanel();
      return;
    }

    // Movement (screen-relative: W=up, S=down, A=left, D=right)
    const speed = 6;
    let vx = 0, vy = 0;
    if (this.cursors.left.isDown || this.wasd.A.isDown) vx = -speed;
    if (this.cursors.right.isDown || this.wasd.D.isDown) vx = speed;
    if (this.cursors.up.isDown || this.wasd.W.isDown) vy = -speed;
    if (this.cursors.down.isDown || this.wasd.S.isDown) vy = speed;

    // Animate
    if (vx !== 0 || vy !== 0) {
      if (this.playerBody.anims.currentAnim?.key !== 'player_run') {
        this.playerBody.play('player_run');
      }
      if (vx < 0) this.playerBody.setFlipX(true);
      else if (vx > 0) this.playerBody.setFlipX(false);
    } else {
      if (this.playerBody.anims.isPlaying) {
        this.playerBody.stop();
        this.playerBody.setTexture('white_idle', 0);
      }
    }

    let nx = this.playerX + vx;
    let ny = this.playerY + vy;

    // Door checks
    const adj = ADJACENCY[this.currentRoom] || {};
    const cx = ROOM_X + ROOM_W / 2;
    const cy = ROOM_Y + ROOM_H / 2;

    for (const [dir, target] of Object.entries(adj)) {
      let trigger = false;
      const inDoorH = Math.abs(nx - cx) < DOOR_W / 2;
      const inDoorV = Math.abs(ny - cy) < DOOR_W / 2;
      switch (dir) {
        case 'up':    trigger = ny < ROOM_Y && inDoorH; break;
        case 'down':  trigger = ny > ROOM_Y + ROOM_H && inDoorH; break;
        case 'left':  trigger = nx < ROOM_X && inDoorV; break;
        case 'right': trigger = nx > ROOM_X + ROOM_W && inDoorV; break;
      }
      if (trigger) {
        this.transitioning = true;
        this.cameras.main.fadeOut(200, 0, 0, 0);
        this.cameras.main.once('camerafadeoutcomplete', () => {
          this.drawRoom(target, dir);
          this.cameras.main.fadeIn(200, 0, 0, 0);
          this.cameras.main.once('camerafadeincomplete', () => { this.transitioning = false; });
        });
        return;
      }
    }

    // Clamp
    const inDoorH = Math.abs(nx - cx) < DOOR_W / 2;
    const inDoorV = Math.abs(ny - cy) < DOOR_W / 2;
    const minX = (adj.left && inDoorV) ? ROOM_X - 40 : ROOM_X + 20;
    const maxX = (adj.right && inDoorV) ? ROOM_X + ROOM_W + 40 : ROOM_X + ROOM_W - 20;
    const minY = (adj.up && inDoorH) ? ROOM_Y - 40 : ROOM_Y + 20;
    const maxY = (adj.down && inDoorH) ? ROOM_Y + ROOM_H + 40 : ROOM_Y + ROOM_H - 20;

    nx = Phaser.Math.Clamp(nx, minX, maxX);
    ny = Phaser.Math.Clamp(ny, minY, maxY);

    // ─── Collision with furniture ───
    // Player foot position: container y is roughly at waist, feet are ~20px below
    const footOff = 20;
    const fx = nx, fy = ny + footOff; // foot center
    const pw = 14, ph = 8; // player foot hitbox half-sizes
    for (const c of this.colliders) {
      if (fx + pw > c.x && fx - pw < c.x + c.w && fy + ph > c.y && fy - ph < c.y + c.h) {
        const overlapL = (fx + pw) - c.x;
        const overlapR = (c.x + c.w) - (fx - pw);
        const overlapT = (fy + ph) - c.y;
        const overlapB = (c.y + c.h) - (fy - ph);
        const minOverlap = Math.min(overlapL, overlapR, overlapT, overlapB);
        if (minOverlap === overlapL) nx = c.x - pw - footOff * 0;
        else if (minOverlap === overlapR) nx = c.x + c.w + pw;
        else if (minOverlap === overlapT) ny = c.y - ph - footOff;
        else ny = c.y + c.h + ph - footOff;
      }
    }

    this.playerX = nx;
    this.playerY = ny;
    this.playerBody.setPosition(nx, ny - 16);
    this.playerShadow.setPosition(nx, ny + 4);
    this.playerBody.sortY = ny + 20; // sort by foot position

    // Wise NPC proximity check
    this.updateWiseNPC(nx, ny);

    // GPU wall proximity detail
    this.updateGPUWallProximity(nx, ny);

    // ─── Debug toggle (G key) ───
    if (Phaser.Input.Keyboard.JustDown(this.debugKey)) {
      this.debugMode = !this.debugMode;
      this.debugLayer.setVisible(this.debugMode);
    }
    if (this.debugMode) {
      this.debugGfx.clear();
      // Draw walkable area in green
      this.debugGfx.fillStyle(0x00ff00, 0.15);
      this.debugGfx.fillRect(ROOM_X, ROOM_Y, ROOM_W, ROOM_H);
      // Draw colliders in red
      this.debugGfx.fillStyle(0xff0000, 0.35);
      for (const c of this.colliders) {
        this.debugGfx.fillRect(c.x, c.y, c.w, c.h);
      }
      // Draw collider outlines
      this.debugGfx.lineStyle(1, 0xff0000, 0.8);
      for (const c of this.colliders) {
        this.debugGfx.strokeRect(c.x, c.y, c.w, c.h);
      }
      // Player foot position (collision point)
      const dfx = nx, dfy = ny + 20;
      this.debugGfx.fillStyle(0xffff00, 0.9);
      this.debugGfx.fillCircle(dfx, dfy, 4);
      // Player foot hitbox
      this.debugGfx.lineStyle(2, 0xffff00, 0.8);
      this.debugGfx.strokeRect(dfx - 14, dfy - 8, 28, 16);
    }

    // ─── Y-depth sort everything in mainLayer ───
    // Container.sort() reorders the internal child list = actual render order
    this.mainLayer.sort('sortY', (a, b) => {
      return (a.sortY ?? a.y ?? 0) - (b.sortY ?? b.y ?? 0);
    });

    // ─── Space interaction ───
    if (Phaser.Input.Keyboard.JustDown(this.spaceKey)) {
      // Check wise NPC first
      if (this.wiseNPCPos && this.wiseDialogueShown) {
        this.openChat();
        return;
      }

      let closest = null;
      let closestDist = 80;

      for (const [id, container] of Object.entries(this.agentSprites)) {
        const d = Phaser.Math.Distance.Between(nx, ny, container.npcX, container.npcY);
        if (d < closestDist) { closestDist = d; closest = { type: 'agent', info: container.agentInfo }; }
      }

      if (this.currentRoom === 'server') {
        this.mainLayer.each(child => {
          if (child.getData && child.getData('type') === 'server') {
            const d = Phaser.Math.Distance.Between(nx, ny, child.x || 0, child.y || 0);
            if (d < closestDist) { closestDist = d; closest = { type: 'server', info: child.serverInfo }; }
          }
        });
      }

      // GPU wall racks in lobby
      if (this.currentRoom === 'lobby' && this.gpuWall) {
        for (const [id, entry] of Object.entries(this.gpuWall)) {
          const d = Phaser.Math.Distance.Between(nx, ny, entry.x, entry.y);
          if (d < closestDist) {
            const srvData = (this.serverData.servers || []).find(s => s.id === id);
            if (srvData) { closestDist = d; closest = { type: 'server', info: srvData }; }
          }
        }
      }

      if (closest) this.showInfoPanel(closest);
    }
  }
}

// ═══════════════════════════════════════════════════════════════
const config = {
  type: Phaser.AUTO,
  width: CANVAS_W,
  height: CANVAS_H,
  parent: 'game-container',
  pixelArt: true,
  backgroundColor: '#2d3a2d',
  scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH },
  scene: [MainScene],
};

const game = new Phaser.Game(config);
