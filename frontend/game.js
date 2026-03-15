// ═══════════════════════════════════════════════════════════════
//  Pixel Office RPG — Phaser 3 Game
//  Isaac-style room navigation, agent NPCs, server room
// ═══════════════════════════════════════════════════════════════

const API_BASE = 'http://127.0.0.1:19100';

// ─── Room definitions ───
// Each room: { id, name, color, doors: [{dir, target}], furniture: [...] }
const ROOM_W = 640;
const ROOM_H = 480;
const TILE = 32;
const DOOR_SIZE = 64;
const WALL_THICK = 32;

const ROOMS = {
  lobby:      { id: 'lobby',      name: '大厅',       color: 0x3a3a5c, doors: ['right','down','left'], icon: '🏠' },
  workspace:  { id: 'workspace',  name: '工作室',     color: 0x2d4a3e, doors: ['right'],               icon: '💻' },
  debug_room: { id: 'debug_room', name: 'Debug室',    color: 0x4a2d2d, doors: ['left'],                icon: '🐛' },
  lab:        { id: 'lab',        name: '研究室',      color: 0x2d3a4a, doors: ['right'],               icon: '📚' },
  lounge:     { id: 'lounge',     name: '休息室',      color: 0x4a3a2d, doors: ['up','down','left'],    icon: '☕' },
  server:     { id: 'server',     name: '服务器机房',   color: 0x1a2a3a, doors: ['up'],                  icon: '🖥' },
};

// Adjacency: door direction → neighbor room
const ADJACENCY = {
  lobby:      { left: 'workspace', right: 'debug_room', down: 'lounge' },
  workspace:  { right: 'lobby' },
  debug_room: { left: 'lobby' },
  lab:        { right: 'lounge' },
  lounge:     { up: 'lobby', down: 'server', left: 'lab' },
  server:     { up: 'lounge' },
};

// Door positions (center of door in room coords)
function doorPos(dir) {
  switch(dir) {
    case 'up':    return { x: ROOM_W/2, y: WALL_THICK/2 };
    case 'down':  return { x: ROOM_W/2, y: ROOM_H - WALL_THICK/2 };
    case 'left':  return { x: WALL_THICK/2, y: ROOM_H/2 };
    case 'right': return { x: ROOM_W - WALL_THICK/2, y: ROOM_H/2 };
  }
}

// Opposite direction
function oppositeDir(dir) {
  return { up:'down', down:'up', left:'right', right:'left' }[dir];
}

// Spawn position when entering from a direction
function spawnPos(fromDir) {
  switch(fromDir) {
    case 'up':    return { x: ROOM_W/2, y: ROOM_H - WALL_THICK - 40 };
    case 'down':  return { x: ROOM_W/2, y: WALL_THICK + 40 };
    case 'left':  return { x: ROOM_W - WALL_THICK - 40, y: ROOM_H/2 };
    case 'right': return { x: WALL_THICK + 40, y: ROOM_H/2 };
  }
}


// ═══════════════════════════════════════════════════════════════
//  Main Scene
// ═══════════════════════════════════════════════════════════════
class MainScene extends Phaser.Scene {
  constructor() {
    super('MainScene');
    this.currentRoom = 'lobby';
    this.agents = [];
    this.serverData = { servers: [] };
    this.agentSprites = {};
    this.transitioning = false;
    this.interactTarget = null;
    this.infoPanel = null;
  }

  preload() {
    // We'll generate pixel sprites programmatically (no external assets needed for prototype)
  }

  create() {
    // ─── Generate textures ───
    this.generateTextures();

    // ─── Room graphics container ───
    this.roomGroup = this.add.container(0, 0);

    // ─── Player ───
    this.player = this.add.sprite(ROOM_W/2, ROOM_H/2, 'player', 0);
    this.player.setDepth(100);

    // ─── Agent layer ───
    this.agentGroup = this.add.container(0, 0);
    this.agentGroup.setDepth(90);

    // ─── UI layer (room name, minimap, info panel) ───
    this.uiGroup = this.add.container(0, 0);
    this.uiGroup.setDepth(200);

    // ─── Controls ───
    this.cursors = this.input.keyboard.createCursorKeys();
    this.wasd = this.input.keyboard.addKeys('W,A,S,D');
    this.spaceKey = this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.SPACE);

    // ─── Draw initial room ───
    this.drawRoom(this.currentRoom);
    this.drawMinimap();
    this.drawRoomLabel();

    // ─── Fetch data periodically ───
    this.time.addEvent({ delay: 2000, callback: () => this.fetchAgents(), loop: true });
    this.time.addEvent({ delay: 1000, callback: () => this.fetchServerStatus(), loop: true });
    this.fetchAgents();
    this.fetchServerStatus();
  }

  // ─── Texture generation (pixel art, no external files) ───
  generateTextures() {
    // Player character (16x16 scaled)
    const pg = this.make.graphics({ add: false });
    // body
    pg.fillStyle(0x4fc3f7); pg.fillRect(4,4,8,6);
    // head
    pg.fillStyle(0xffcc80); pg.fillRect(5,0,6,5);
    // eyes
    pg.fillStyle(0x333333); pg.fillRect(6,2,1,1); pg.fillRect(9,2,1,1);
    // legs
    pg.fillStyle(0x3949ab); pg.fillRect(5,10,3,4); pg.fillRect(8,10,3,4);
    // shoes
    pg.fillStyle(0x5d4037); pg.fillRect(5,14,3,2); pg.fillRect(8,14,3,2);
    pg.generateTexture('player', 16, 16);
    pg.destroy();

    // Player walk frames
    for (let f = 0; f < 2; f++) {
      const wg = this.make.graphics({ add: false });
      wg.fillStyle(0x4fc3f7); wg.fillRect(4,4,8,6);
      wg.fillStyle(0xffcc80); wg.fillRect(5,0,6,5);
      wg.fillStyle(0x333333); wg.fillRect(6,2,1,1); wg.fillRect(9,2,1,1);
      wg.fillStyle(0x3949ab);
      if (f === 0) { wg.fillRect(4,10,3,4); wg.fillRect(9,10,3,4); }
      else { wg.fillRect(6,10,3,4); wg.fillRect(7,10,3,4); }
      wg.fillStyle(0x5d4037);
      if (f === 0) { wg.fillRect(4,14,3,2); wg.fillRect(9,14,3,2); }
      else { wg.fillRect(6,14,3,2); wg.fillRect(7,14,3,2); }
      wg.generateTexture('player_walk_' + f, 16, 16);
      wg.destroy();
    }

    // NPC/Agent character (different colors per state)
    const stateColors = {
      idle: 0x81c784, writing: 0xffd54f, executing: 0xff8a65,
      researching: 0x64b5f6, syncing: 0xba68c8, error: 0xef5350
    };
    for (const [state, color] of Object.entries(stateColors)) {
      const ng = this.make.graphics({ add: false });
      ng.fillStyle(color); ng.fillRect(4,4,8,6);
      ng.fillStyle(0xffcc80); ng.fillRect(5,0,6,5);
      ng.fillStyle(0x333333); ng.fillRect(6,2,1,1); ng.fillRect(9,2,1,1);
      ng.fillStyle(0x555555); ng.fillRect(5,10,3,5); ng.fillRect(8,10,3,5);
      ng.generateTexture('npc_' + state, 16, 16);
      ng.destroy();
    }

    // Server rack texture (32x48)
    const sg = this.make.graphics({ add: false });
    sg.fillStyle(0x37474f); sg.fillRect(0,0,32,48);
    sg.fillStyle(0x263238); sg.fillRect(2,2,28,44);
    // drive bays
    for (let y = 4; y < 44; y += 6) {
      sg.fillStyle(0x455a64); sg.fillRect(4, y, 24, 4);
      sg.fillStyle(0x00e676); sg.fillRect(26, y+1, 2, 2); // LED
    }
    sg.generateTexture('server_rack', 32, 48);
    sg.destroy();

    // Furniture textures
    // Desk
    const dg = this.make.graphics({ add: false });
    dg.fillStyle(0x795548); dg.fillRect(0,8,40,16);
    dg.fillStyle(0x5d4037); dg.fillRect(2,24,4,12); dg.fillRect(34,24,4,12);
    dg.fillStyle(0x90caf9); dg.fillRect(8,2,16,10); // monitor
    dg.fillStyle(0x333333); dg.fillRect(14,12,4,4); // monitor stand
    dg.generateTexture('desk', 40, 36);
    dg.destroy();

    // Sofa
    const sfg = this.make.graphics({ add: false });
    sfg.fillStyle(0xc62828); sfg.fillRect(0,4,48,20);
    sfg.fillStyle(0xb71c1c); sfg.fillRect(0,0,6,24); sfg.fillRect(42,0,6,24);
    sfg.fillStyle(0xd32f2f); sfg.fillRect(6,8,36,12);
    sfg.generateTexture('sofa', 48, 24);
    sfg.destroy();

    // Bookshelf
    const bg = this.make.graphics({ add: false });
    bg.fillStyle(0x5d4037); bg.fillRect(0,0,36,48);
    bg.fillStyle(0x4e342e); bg.fillRect(2,2,32,44);
    const bookColors = [0xe53935,0x1e88e5,0x43a047,0xfdd835,0x8e24aa,0xff6f00];
    for (let row = 0; row < 3; row++) {
      for (let col = 0; col < 4; col++) {
        bg.fillStyle(bookColors[(row*4+col)%bookColors.length]);
        bg.fillRect(4+col*8, 4+row*15, 6, 13);
      }
    }
    bg.generateTexture('bookshelf', 36, 48);
    bg.destroy();

    // Coffee machine
    const cg = this.make.graphics({ add: false });
    cg.fillStyle(0x616161); cg.fillRect(4,0,16,24);
    cg.fillStyle(0x424242); cg.fillRect(6,2,12,16);
    cg.fillStyle(0xff5722); cg.fillRect(10,20,4,2); // button
    cg.fillStyle(0x795548); cg.fillRect(8,24,8,6); // cup
    cg.generateTexture('coffee', 24, 30);
    cg.destroy();

    // Bug sprite for debug room
    const bugG = this.make.graphics({ add: false });
    bugG.fillStyle(0x4caf50); bugG.fillRect(4,4,8,8);
    bugG.fillStyle(0x333333); bugG.fillRect(2,2,2,2); bugG.fillRect(12,2,2,2); // antennae
    bugG.fillStyle(0x388e3c); bugG.fillRect(1,6,3,4); bugG.fillRect(12,6,3,4); // legs
    bugG.fillStyle(0x333333); bugG.fillRect(6,6,1,1); bugG.fillRect(9,6,1,1); // eyes
    bugG.generateTexture('bug', 16, 16);
    bugG.destroy();
  }

  // ─── Draw a room ───
  drawRoom(roomId, fromDir) {
    const room = ROOMS[roomId];
    this.roomGroup.removeAll(true);
    this.currentRoom = roomId;

    // Floor
    const floor = this.add.rectangle(ROOM_W/2, ROOM_H/2, ROOM_W, ROOM_H, room.color);
    this.roomGroup.add(floor);

    // Floor tiles pattern
    const tileG = this.add.graphics();
    tileG.lineStyle(1, 0xffffff, 0.05);
    for (let x = 0; x <= ROOM_W; x += TILE) { tileG.lineBetween(x, 0, x, ROOM_H); }
    for (let y = 0; y <= ROOM_H; y += TILE) { tileG.lineBetween(0, y, ROOM_W, y); }
    this.roomGroup.add(tileG);

    // Walls
    const wallColor = Phaser.Display.Color.IntegerToColor(room.color).brighten(15).color;
    const adj = ADJACENCY[roomId] || {};
    const walls = this.add.graphics();
    walls.fillStyle(wallColor, 1);

    // Top wall
    if (!adj.up && !room.doors.includes('up')) {
      walls.fillRect(0, 0, ROOM_W, WALL_THICK);
    } else {
      walls.fillRect(0, 0, ROOM_W/2 - DOOR_SIZE/2, WALL_THICK);
      walls.fillRect(ROOM_W/2 + DOOR_SIZE/2, 0, ROOM_W/2 - DOOR_SIZE/2, WALL_THICK);
    }
    // Bottom wall
    if (!adj.down && !room.doors.includes('down')) {
      walls.fillRect(0, ROOM_H - WALL_THICK, ROOM_W, WALL_THICK);
    } else {
      walls.fillRect(0, ROOM_H - WALL_THICK, ROOM_W/2 - DOOR_SIZE/2, WALL_THICK);
      walls.fillRect(ROOM_W/2 + DOOR_SIZE/2, ROOM_H - WALL_THICK, ROOM_W/2 - DOOR_SIZE/2, WALL_THICK);
    }
    // Left wall
    if (!adj.left && !room.doors.includes('left')) {
      walls.fillRect(0, 0, WALL_THICK, ROOM_H);
    } else {
      walls.fillRect(0, 0, WALL_THICK, ROOM_H/2 - DOOR_SIZE/2);
      walls.fillRect(0, ROOM_H/2 + DOOR_SIZE/2, WALL_THICK, ROOM_H/2 - DOOR_SIZE/2);
    }
    // Right wall
    if (!adj.right && !room.doors.includes('right')) {
      walls.fillRect(ROOM_W - WALL_THICK, 0, WALL_THICK, ROOM_H);
    } else {
      walls.fillRect(ROOM_W - WALL_THICK, 0, WALL_THICK, ROOM_H/2 - DOOR_SIZE/2);
      walls.fillRect(ROOM_W - WALL_THICK, ROOM_H/2 + DOOR_SIZE/2, WALL_THICK, ROOM_H/2 - DOOR_SIZE/2);
    }
    this.roomGroup.add(walls);

    // Door indicators (arrows)
    for (const dir of Object.keys(adj)) {
      const dp = doorPos(dir);
      const arrow = this.add.text(dp.x, dp.y, dir === 'up' ? '▲' : dir === 'down' ? '▼' : dir === 'left' ? '◀' : '▶', {
        fontSize: '16px', color: '#ffffff', fontFamily: 'monospace'
      }).setOrigin(0.5).setAlpha(0.6);
      this.roomGroup.add(arrow);

      // door label
      const targetRoom = ROOMS[adj[dir]];
      if (targetRoom) {
        const labelY = dir === 'up' ? dp.y + 14 : dir === 'down' ? dp.y - 14 : dp.y + 14;
        const label = this.add.text(dp.x, labelY, targetRoom.name, {
          fontSize: '10px', color: '#aaaaaa', fontFamily: 'monospace'
        }).setOrigin(0.5).setAlpha(0.5);
        this.roomGroup.add(label);
      }
    }

    // Room-specific furniture
    this.drawFurniture(roomId);

    // Update agents display
    this.drawAgents();
    this.drawRoomLabel();
    this.drawMinimap();

    // Player position
    if (fromDir) {
      const sp = spawnPos(fromDir);
      this.player.setPosition(sp.x, sp.y);
    }

    // Server room special rendering
    if (roomId === 'server') {
      this.drawServerRacks();
    }
  }

  // ─── Room furniture ───
  drawFurniture(roomId) {
    const items = [];
    switch(roomId) {
      case 'lobby':
        // Welcome mat / reception
        items.push(this.add.rectangle(ROOM_W/2, ROOM_H/2 - 40, 80, 8, 0x795548));
        items.push(this.add.text(ROOM_W/2, ROOM_H/2 - 80, '🏠 Agent Team HQ', {
          fontSize: '14px', color: '#cccccc', fontFamily: 'monospace'
        }).setOrigin(0.5));
        // Some potted plants
        items.push(this.add.circle(80, 80, 12, 0x4caf50));
        items.push(this.add.circle(ROOM_W-80, 80, 12, 0x4caf50));
        break;

      case 'workspace':
        // Desks
        for (let i = 0; i < 3; i++) {
          const dx = 120 + i * 160;
          items.push(this.add.sprite(dx, 160, 'desk').setScale(2));
          // Chair
          items.push(this.add.circle(dx, 200, 8, 0x455a64));
        }
        items.push(this.add.text(ROOM_W/2, 60, '💻 工作室', {
          fontSize: '12px', color: '#aaaaaa', fontFamily: 'monospace'
        }).setOrigin(0.5));
        break;

      case 'debug_room':
        // Bug decorations
        for (let i = 0; i < 5; i++) {
          const bx = 100 + Math.random() * (ROOM_W - 200);
          const by = 80 + Math.random() * (ROOM_H - 160);
          const bug = this.add.sprite(bx, by, 'bug').setScale(2).setAlpha(0.6);
          this.tweens.add({
            targets: bug, x: bx + Phaser.Math.Between(-20, 20),
            y: by + Phaser.Math.Between(-20, 20),
            duration: 2000 + Math.random() * 2000, yoyo: true, repeat: -1
          });
          items.push(bug);
        }
        // Terminal
        items.push(this.add.rectangle(ROOM_W/2, ROOM_H/2, 80, 50, 0x1b1b1b));
        items.push(this.add.text(ROOM_W/2, ROOM_H/2, '> stack trace...', {
          fontSize: '8px', color: '#ef5350', fontFamily: 'monospace'
        }).setOrigin(0.5));
        items.push(this.add.text(ROOM_W/2, 60, '🐛 Debug室', {
          fontSize: '12px', color: '#aaaaaa', fontFamily: 'monospace'
        }).setOrigin(0.5));
        break;

      case 'lab':
        // Bookshelves
        for (let i = 0; i < 3; i++) {
          items.push(this.add.sprite(80 + i * 120, 80, 'bookshelf').setScale(2));
        }
        // Whiteboard
        items.push(this.add.rectangle(ROOM_W/2, 340, 200, 80, 0xfafafa));
        items.push(this.add.text(ROOM_W/2, 340, 'E = mc²\nf(x) = ∫ dx', {
          fontSize: '10px', color: '#333333', fontFamily: 'monospace', align: 'center'
        }).setOrigin(0.5));
        items.push(this.add.text(ROOM_W/2, 60, '📚 研究室', {
          fontSize: '12px', color: '#aaaaaa', fontFamily: 'monospace'
        }).setOrigin(0.5));
        break;

      case 'lounge':
        // Sofas
        items.push(this.add.sprite(200, 180, 'sofa').setScale(2));
        items.push(this.add.sprite(440, 180, 'sofa').setScale(2));
        // Coffee machine
        items.push(this.add.sprite(ROOM_W - 80, 120, 'coffee').setScale(2));
        // Table
        items.push(this.add.rectangle(320, 280, 100, 60, 0x5d4037));
        items.push(this.add.text(ROOM_W/2, 60, '☕ 休息室', {
          fontSize: '12px', color: '#aaaaaa', fontFamily: 'monospace'
        }).setOrigin(0.5));
        break;

      case 'server':
        items.push(this.add.text(ROOM_W/2, 50, '🖥 服务器机房', {
          fontSize: '12px', color: '#88ccff', fontFamily: 'monospace'
        }).setOrigin(0.5));
        break;
    }
    items.forEach(item => { item.setDepth(50); this.roomGroup.add(item); });
  }

  // ─── Server room: draw racks with live data ───
  drawServerRacks() {
    if (this.serverRackGroup) this.serverRackGroup.removeAll(true);
    this.serverRackGroup = this.add.container(0, 0).setDepth(60);

    const servers = this.serverData.servers || [];
    const startX = 80;
    const spacing = 120;

    servers.forEach((srv, i) => {
      const x = startX + (i % 4) * spacing;
      const y = i < 4 ? 160 : 320;

      // Rack sprite
      const rack = this.add.sprite(x, y, 'server_rack').setScale(2.5);
      this.serverRackGroup.add(rack);

      // Server name
      const nameText = this.add.text(x, y - 68, srv.name, {
        fontSize: '10px', color: '#ffffff', fontFamily: 'monospace', fontStyle: 'bold'
      }).setOrigin(0.5);
      this.serverRackGroup.add(nameText);

      // GPU model
      const modelText = this.add.text(x, y - 56, srv.gpu_model, {
        fontSize: '8px', color: '#888888', fontFamily: 'monospace'
      }).setOrigin(0.5);
      this.serverRackGroup.add(modelText);

      // GPU usage bar
      const totalGpus = srv.gpus ? srv.gpus.length : 0;
      const usedGpus = srv.gpus ? srv.gpus.filter(g => g.util > 10).length : 0;

      // Bar background
      const barW = 60;
      const barH = 8;
      const barX = x - barW/2;
      const barY = y + 68;
      const barBg = this.add.rectangle(x, barY, barW, barH, 0x333333);
      this.serverRackGroup.add(barBg);

      // Bar fill
      const fillW = totalGpus > 0 ? (usedGpus / totalGpus) * barW : 0;
      const fillColor = usedGpus/totalGpus > 0.9 ? 0xef5350 : usedGpus/totalGpus > 0.6 ? 0xffd54f : 0x4caf50;
      if (fillW > 0) {
        const barFill = this.add.rectangle(x - barW/2 + fillW/2, barY, fillW, barH, fillColor);
        this.serverRackGroup.add(barFill);
      }

      // Usage text
      const usageText = this.add.text(x, barY + 12, `${usedGpus}/${totalGpus} GPU`, {
        fontSize: '8px', color: '#aaaaaa', fontFamily: 'monospace'
      }).setOrigin(0.5);
      this.serverRackGroup.add(usageText);

      // Temperature (average)
      const avgTemp = srv.gpus && srv.gpus.length > 0
        ? Math.round(srv.gpus.reduce((s,g) => s+g.temp, 0) / srv.gpus.length)
        : 0;
      const tempColor = avgTemp >= 80 ? '#ef5350' : avgTemp >= 70 ? '#ffd54f' : '#4caf50';
      const tempText = this.add.text(x, barY + 24, `${avgTemp}°C`, {
        fontSize: '8px', color: tempColor, fontFamily: 'monospace'
      }).setOrigin(0.5);
      this.serverRackGroup.add(tempText);

      // Status LED
      const statusColors = { normal: 0x4caf50, busy: 0xffd54f, error: 0xef5350, offline: 0x666666 };
      const ledColor = statusColors[srv.status] || 0x666666;
      const led = this.add.circle(x + 30, y - 55, 4, ledColor);
      this.serverRackGroup.add(led);

      // Blinking LED animation
      this.tweens.add({
        targets: led, alpha: 0.3, duration: 500 + Math.random()*500,
        yoyo: true, repeat: -1
      });

      // Store reference for interaction
      rack.setInteractive();
      rack.serverInfo = srv;
      rack.setData('type', 'server');
    });
  }

  // ─── Draw agent NPCs ───
  drawAgents() {
    // Clear existing
    this.agentGroup.removeAll(true);
    this.agentSprites = {};

    const roomAgents = this.agents.filter(a => {
      const agentRoom = a.room || 'lobby';
      return agentRoom === this.currentRoom;
    });

    // Position agents in room
    const positions = this.getAgentPositions(roomAgents.length);

    roomAgents.forEach((agent, i) => {
      const pos = positions[i];
      const texKey = 'npc_' + (agent.state || 'idle');

      const sprite = this.add.sprite(pos.x, pos.y, texKey).setScale(2);
      this.agentGroup.add(sprite);

      // Name label
      const name = this.add.text(pos.x, pos.y - 24, agent.name || agent.id, {
        fontSize: '9px', color: '#ffffff', fontFamily: 'monospace',
        backgroundColor: '#00000088', padding: { x: 3, y: 1 }
      }).setOrigin(0.5);
      this.agentGroup.add(name);

      // State bubble
      const detail = agent.detail || agent.state;
      const bubble = this.add.text(pos.x, pos.y - 38, detail, {
        fontSize: '7px', color: '#cccccc', fontFamily: 'monospace',
        backgroundColor: '#33333399', padding: { x: 3, y: 1 },
        wordWrap: { width: 100 }
      }).setOrigin(0.5);
      this.agentGroup.add(bubble);

      // Idle animation
      this.tweens.add({
        targets: sprite, y: pos.y - 3, duration: 1000 + Math.random()*500,
        yoyo: true, repeat: -1, ease: 'Sine.easeInOut'
      });

      sprite.agentInfo = agent;
      sprite.setInteractive();
      sprite.setData('type', 'agent');
      this.agentSprites[agent.id] = sprite;
    });
  }

  getAgentPositions(count) {
    const positions = [];
    const startX = 160;
    const startY = 260;
    const gap = 100;
    for (let i = 0; i < count; i++) {
      positions.push({
        x: startX + (i % 4) * gap,
        y: startY + Math.floor(i / 4) * 80
      });
    }
    return positions;
  }

  // ─── Minimap ───
  drawMinimap() {
    if (this.minimapGroup) this.minimapGroup.removeAll(true);
    this.minimapGroup = this.add.container(0, 0).setDepth(300);

    const mapX = ROOM_W - 130;
    const mapY = 10;
    const cellW = 28;
    const cellH = 20;

    // Background
    const bg = this.add.rectangle(mapX + 50, mapY + 50, 120, 100, 0x000000, 0.6);
    this.minimapGroup.add(bg);

    // Room positions on minimap
    const layout = {
      workspace:  { gx: 0, gy: 0 },
      lobby:      { gx: 1, gy: 0 },
      debug_room: { gx: 2, gy: 0 },
      lab:        { gx: 0, gy: 1 },
      lounge:     { gx: 1, gy: 1 },
      server:     { gx: 1, gy: 2 },
    };

    for (const [id, pos] of Object.entries(layout)) {
      const rx = mapX + pos.gx * (cellW + 4) + 10;
      const ry = mapY + pos.gy * (cellH + 4) + 10;
      const color = id === this.currentRoom ? 0x4fc3f7 : 0x555555;
      const cell = this.add.rectangle(rx + cellW/2, ry + cellH/2, cellW, cellH, color);
      this.minimapGroup.add(cell);

      const icon = this.add.text(rx + cellW/2, ry + cellH/2, ROOMS[id].icon, {
        fontSize: '10px'
      }).setOrigin(0.5);
      this.minimapGroup.add(icon);
    }

    // Agent dots on minimap
    this.agents.forEach(agent => {
      const agentRoom = agent.room || 'lobby';
      const pos = layout[agentRoom];
      if (!pos) return;
      const rx = mapX + pos.gx * (cellW + 4) + 10;
      const ry = mapY + pos.gy * (cellH + 4) + 10;
      const dot = this.add.circle(
        rx + 4 + Math.random() * (cellW - 8),
        ry + 4 + Math.random() * (cellH - 8),
        2, 0xff8a65
      );
      this.minimapGroup.add(dot);
    });
  }

  // ─── Room label ───
  drawRoomLabel() {
    if (this.roomLabel) this.roomLabel.destroy();
    const room = ROOMS[this.currentRoom];
    this.roomLabel = this.add.text(16, 12, `${room.icon} ${room.name}`, {
      fontSize: '16px', color: '#ffffff', fontFamily: 'monospace',
      backgroundColor: '#00000088', padding: { x: 6, y: 3 }
    }).setDepth(300);
  }

  // ─── Info panel (space key interaction) ───
  showInfoPanel(data) {
    this.hideInfoPanel();

    const panelW = 300;
    const panelH = 200;
    const px = ROOM_W/2 - panelW/2;
    const py = ROOM_H/2 - panelH/2;

    this.infoPanel = this.add.container(0, 0).setDepth(500);

    // Dim overlay
    const overlay = this.add.rectangle(ROOM_W/2, ROOM_H/2, ROOM_W, ROOM_H, 0x000000, 0.5);
    overlay.setInteractive();
    this.infoPanel.add(overlay);

    // Panel bg
    const bg = this.add.rectangle(ROOM_W/2, ROOM_H/2, panelW, panelH, 0x1a1a2e);
    this.infoPanel.add(bg);
    const border = this.add.rectangle(ROOM_W/2, ROOM_H/2, panelW, panelH);
    border.setStrokeStyle(2, 0x4fc3f7);
    this.infoPanel.add(border);

    if (data.type === 'agent') {
      const a = data.info;
      const lines = [
        `${a.name || a.id}`,
        ``,
        `状态: ${a.state || 'unknown'}`,
        `详情: ${a.detail || '-'}`,
        `更新: ${a.updated_at || '-'}`,
      ];
      const text = this.add.text(ROOM_W/2, ROOM_H/2, lines.join('\n'), {
        fontSize: '12px', color: '#ffffff', fontFamily: 'monospace',
        align: 'center', lineSpacing: 6
      }).setOrigin(0.5);
      this.infoPanel.add(text);
    } else if (data.type === 'server') {
      const srv = data.info;
      let lines = [`${srv.name} (${srv.gpu_model})`, `状态: ${srv.status}`, ''];
      if (srv.gpus) {
        srv.gpus.forEach(g => {
          const bar = '█'.repeat(Math.round(g.util/10)) + '░'.repeat(10 - Math.round(g.util/10));
          lines.push(`GPU${g.index} ${bar} ${g.util}% ${g.temp}°C ${g.process || ''}`);
        });
      }
      if (srv.jobs) {
        lines.push('', '--- Jobs ---');
        srv.jobs.forEach(j => lines.push(`${j.name} ${j.runtime}/${j.wall_time}`));
      }
      const text = this.add.text(ROOM_W/2, ROOM_H/2, lines.join('\n'), {
        fontSize: '9px', color: '#88ccff', fontFamily: 'monospace',
        align: 'left', lineSpacing: 3
      }).setOrigin(0.5);
      this.infoPanel.add(text);
    }

    // Close hint
    const hint = this.add.text(ROOM_W/2, ROOM_H/2 + panelH/2 - 16, '按 SPACE 关闭', {
      fontSize: '10px', color: '#666666', fontFamily: 'monospace'
    }).setOrigin(0.5);
    this.infoPanel.add(hint);
  }

  hideInfoPanel() {
    if (this.infoPanel) {
      this.infoPanel.removeAll(true);
      this.infoPanel.destroy();
      this.infoPanel = null;
    }
  }

  // ─── API fetches ───
  fetchAgents() {
    fetch(`${API_BASE}/agents`)
      .then(r => r.json())
      .then(data => {
        this.agents = data;
        this.drawAgents();
        this.drawMinimap();
      })
      .catch(() => {});
  }

  fetchServerStatus() {
    fetch(`${API_BASE}/server-status`)
      .then(r => r.json())
      .then(data => {
        this.serverData = data;
        if (this.currentRoom === 'server') {
          this.drawServerRacks();
        }
      })
      .catch(() => {});
  }

  // ─── Update loop ───
  update() {
    if (this.transitioning) return;

    // Info panel open: only handle close
    if (this.infoPanel) {
      if (Phaser.Input.Keyboard.JustDown(this.spaceKey)) {
        this.hideInfoPanel();
      }
      return;
    }

    // ─── Player movement ───
    const speed = 3;
    let vx = 0, vy = 0;
    if (this.cursors.left.isDown || this.wasd.A.isDown) vx = -speed;
    if (this.cursors.right.isDown || this.wasd.D.isDown) vx = speed;
    if (this.cursors.up.isDown || this.wasd.W.isDown) vy = -speed;
    if (this.cursors.down.isDown || this.wasd.S.isDown) vy = speed;

    // Walk animation toggle
    if (vx !== 0 || vy !== 0) {
      const frame = Math.floor(this.time.now / 200) % 2;
      this.player.setTexture('player_walk_' + frame);
      if (vx < 0) this.player.setFlipX(true);
      else if (vx > 0) this.player.setFlipX(false);
    } else {
      this.player.setTexture('player');
    }

    let nx = this.player.x + vx;
    let ny = this.player.y + vy;

    // Clamp to room bounds, but allow passage through doors
    const adj = ADJACENCY[this.currentRoom] || {};
    const inDoorH = (nx > ROOM_W/2 - DOOR_SIZE/2 && nx < ROOM_W/2 + DOOR_SIZE/2); // near horizontal door
    const inDoorV = (ny > ROOM_H/2 - DOOR_SIZE/2 && ny < ROOM_H/2 + DOOR_SIZE/2); // near vertical door

    const minX = (adj.left && inDoorV) ? 0 : WALL_THICK + 8;
    const maxX = (adj.right && inDoorV) ? ROOM_W : ROOM_W - WALL_THICK - 8;
    const minY = (adj.up && inDoorH) ? 0 : WALL_THICK + 8;
    const maxY = (adj.down && inDoorH) ? ROOM_H : ROOM_H - WALL_THICK - 8;

    nx = Phaser.Math.Clamp(nx, minX, maxX);
    ny = Phaser.Math.Clamp(ny, minY, maxY);

    this.player.setPosition(nx, ny);

    // ─── Door transitions ───
    for (const [dir, targetRoom] of Object.entries(adj)) {
      let shouldTransition = false;
      switch(dir) {
        case 'up':    shouldTransition = ny <= 4 && inDoorH; break;
        case 'down':  shouldTransition = ny >= ROOM_H - 4 && inDoorH; break;
        case 'left':  shouldTransition = nx <= 4 && inDoorV; break;
        case 'right': shouldTransition = nx >= ROOM_W - 4 && inDoorV; break;
      }
      if (shouldTransition) {
        this.transitionToRoom(targetRoom, dir);
        return;
      }
    }

    // ─── Space key: interact with nearest agent or server ───
    if (Phaser.Input.Keyboard.JustDown(this.spaceKey)) {
      // Check agents
      let closest = null;
      let closestDist = 60;

      for (const [id, sprite] of Object.entries(this.agentSprites)) {
        const d = Phaser.Math.Distance.Between(nx, ny, sprite.x, sprite.y);
        if (d < closestDist) {
          closestDist = d;
          closest = { type: 'agent', info: sprite.agentInfo };
        }
      }

      // Check server racks
      if (this.currentRoom === 'server' && this.serverRackGroup) {
        this.serverRackGroup.each(child => {
          if (child.getData && child.getData('type') === 'server') {
            const d = Phaser.Math.Distance.Between(nx, ny, child.x, child.y);
            if (d < closestDist) {
              closestDist = d;
              closest = { type: 'server', info: child.serverInfo };
            }
          }
        });
      }

      if (closest) {
        this.showInfoPanel(closest);
      }
    }
  }

  // ─── Room transition ───
  transitionToRoom(targetRoom, fromDir) {
    this.transitioning = true;

    // Fade out
    this.cameras.main.fadeOut(200, 0, 0, 0);
    this.cameras.main.once('camerafadeoutcomplete', () => {
      this.drawRoom(targetRoom, fromDir);
      this.cameras.main.fadeIn(200, 0, 0, 0);
      this.cameras.main.once('camerafadeincomplete', () => {
        this.transitioning = false;
      });
    });
  }
}


// ═══════════════════════════════════════════════════════════════
//  Game Config
// ═══════════════════════════════════════════════════════════════
const config = {
  type: Phaser.AUTO,
  width: ROOM_W,
  height: ROOM_H,
  parent: 'game-container',
  pixelArt: true,
  backgroundColor: '#1a1a2e',
  scale: {
    mode: Phaser.Scale.FIT,
    autoCenter: Phaser.Scale.CENTER_BOTH,
  },
  scene: [MainScene],
};

const game = new Phaser.Game(config);
