const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
// Metadata only needs getElementsByTagName; keep tests independent of a browser.
global.DOMParser=class {parseFromString(xml){return {getElementsByTagName(tag){const matches=[...xml.matchAll(new RegExp(`<${tag}(?:\\s[^>]*)?>([^<]*)</${tag}>`,'g'))];return matches.map(m=>({textContent:m[1]}));}}}};
const {HelioviewerJp2Metadata}=require('../.test-dist/HelioviewerJp2Metadata');
const {CreatePlaneWithTexture}=require('../.test-dist/model_builder');
const {Texture}=require('three');
const header=fs.readFileSync('tests/fixtures/spice.xml','utf8');
const close=(actual,expected)=>assert.ok(Math.abs(actual-expected)<3e-7,`${actual} != ${expected}`);
test('real SPICE header: row-scaled PC, FITS reference pixel and center',()=>{
 const meta=new HelioviewerJp2Metadata(header,new Date('2021-08-21T07:05:31Z'));
 const w=meta.planeWcs(),r=meta.radiusInArcsec();
 close(w.xx*r,4*0.927240653919);close(w.xy*r,4*-0.102790911342);
 close(w.yx*r,1.098*1.3641747883);close(w.yy*r,1.098*0.927240653919);
 close(w.centerX*r,-0.038375011609444*3600 + 4*-0.102790911342*2.5);
 close(w.centerY*r,-0.026110239703361*3600 + 1.098*0.927240653919*2.5);
});
test('explicit CD takes precedence over PC and CDELT',()=>{
 const cd=header.replace('</fits>','<CD1_1>0.001</CD1_1><CD1_2>0.0002</CD1_2><CD2_1>-0.0003</CD2_1><CD2_2>0.0004</CD2_2></fits>');
 const meta=new HelioviewerJp2Metadata(cd,new Date('2021-08-21T07:05:31Z'));
 const w=meta.planeWcs(),r=meta.radiusInArcsec();
 close(w.xx*r,3.6);close(w.xy*r,0.72);close(w.yx*r,-1.08);close(w.yy*r,1.44);
});
test('SPICE is a bounded curved patch; coronagraph dimensions retain legacy behavior',async()=>{
 const meta=new HelioviewerJp2Metadata(header,new Date('2021-08-21T07:05:31Z'));
 const info={width:192,height:611,solar_radius:240};
 const patch=await CreatePlaneWithTexture(new Texture(),meta,info,602);
 const pos=patch.children[0].geometry.getAttribute('position');
 assert.ok(pos.count>4);
 for(let i=0;i<pos.count;i++){const x=pos.getX(i),y=pos.getY(i),z=pos.getZ(i)-0.001;if(x*x+y*y<1)close(x*x+y*y+z*z,1);}
 const plane=await CreatePlaneWithTexture(new Texture(),meta,info,4);
 close(plane.children[0].geometry.parameters.width,192/240);
 close(plane.children[0].geometry.parameters.height,611/240);
});
test('reflected WCS keeps surface triangles front facing',async()=>{
 const meta={width:()=>2,height:()=>2,glOffsetX:()=>0,planeWcs:()=>({xx:-0.1,xy:0,yx:0,yy:0.1,centerX:0,centerY:0})};
 const patch=await CreatePlaneWithTexture(new Texture(),meta,{width:2,height:2,solar_radius:10},602);
 const normal=patch.children[0].geometry.getAttribute('normal');
 for(let i=0;i<normal.count;i++)assert.ok(normal.getZ(i)>0);
});

test('CCOR-1 uses a flat WCS plane with rotation and translation', async () => {
    const { PLANE_SOURCES, SURFACE_PLANE_SOURCES } =
        require('../.test-dist/sourceinfo');

    assert.ok(PLANE_SOURCES.includes(132));
    assert.ok(!SURFACE_PLANE_SOURCES.includes(132));

    const meta = {
        width: () => 1024,
        height: () => 960,
        glOffsetX: () => 0,
        planeWcs: () => ({
            xx: 0.037,
            xy: 0.014,
            yx: -0.014,
            yy: 0.037,
            centerX: 0.2,
            centerY: -0.1
        })
    };

    const info = {
        width: 1024,
        height: 960,
        solar_radius: 24.6
    };

    const group = await CreatePlaneWithTexture(
        new Texture(), meta, info, 132
    );

    const mesh = group.children[0];
    const pos = mesh.geometry.getAttribute('position');

    assert.equal(pos.count, 4);

    let centerX = 0;
    let centerY = 0;

    for (let i = 0; i < pos.count; i++) {
        assert.equal(pos.getZ(i), 0);
        centerX += pos.getX(i) / pos.count;
        centerY += pos.getY(i) / pos.count;
    }

    assert.ok(Math.abs(centerX - 0.2) < 1e-5);
    assert.ok(Math.abs(centerY + 0.1) < 1e-5);

    assert.ok(Math.abs(
        pos.getY(1) - pos.getY(0) - (-0.014 * 1024)
    ) < 1e-5);

    assert.equal(mesh.position.length(), 0);
});

test('Real CCOR-1 JP2 header produces a finite planar WCS model', async () => {
    const header = fs.readFileSync(
        'tests/fixtures/ccor1.xml', 'utf8'
    );

    const meta = new HelioviewerJp2Metadata(
        header, new Date('2026-09-02T22:00:25Z')
    );

    const wcs = meta.planeWcs();


    for (const value of Object.values(wcs)) {
        assert.ok(Number.isFinite(value));
    }

    const group = await CreatePlaneWithTexture(
        new Texture(),
        meta,
        {
            width: 1024,
            height: 960,
            solar_radius: 24.593183608586756
        },
        132
    );

    const mesh = group.children[0];
    const pos = mesh.geometry.getAttribute('position');

    assert.equal(pos.count, 4);

    for (let i = 0; i < pos.count; i++) {
        assert.ok(Number.isFinite(pos.getX(i)));
        assert.ok(Number.isFinite(pos.getY(i)));
        assert.equal(pos.getZ(i), 0);
    }

    mesh.geometry.computeBoundingBox();

});

test('CCOR-1 updates texture and planar WCS without accumulating offsets', async () => {
    const { UpdateModelTexture } =
        require('../.test-dist/model_builder');

    const makeMeta = (matrix) => ({
        width: () => 1024,
        height: () => 960,
        glOffsetX: () => 0,
        glOffsetY: () => 0,
        planeWcs: () => matrix
    });

    const firstWcs = {
        xx: 0.037,
        xy: 0.014,
        yx: -0.014,
        yy: 0.037,
        centerX: 0.2,
        centerY: -0.1
    };

    const nextWcs = {
        xx: 0.030,
        xy: -0.020,
        yx: 0.020,
        yy: 0.030,
        centerX: -0.4,
        centerY: 0.3
    };

    const info = {
        width: 1024,
        height: 960,
        solar_radius: 24.6
    };

    const oldTexture = new Texture();
    const newTexture = new Texture();

    const group = await CreatePlaneWithTexture(
        oldTexture, makeMeta(firstWcs), info, 132
    );

    const mesh = group.children[0];
    const oldGeometry = mesh.geometry;

    let disposed = false;

    oldGeometry.addEventListener('dispose', () => {
        disposed = true;
    });

    // Simulate a stale mesh offset from the previous observation.
    mesh.position.set(1, 2, 0);

    const nextMeta = makeMeta(nextWcs);

    UpdateModelTexture(
        group, newTexture, info, nextMeta, 132
    );

    assert.ok(disposed);
    assert.notEqual(mesh.geometry, oldGeometry);
    assert.equal(mesh.material.uniforms.tex.value, newTexture);
    assert.equal(mesh.position.length(), 0);

    const checkGeometry = () => {
        const pos = mesh.geometry.getAttribute('position');

        assert.equal(pos.count, 4);

        let cx = 0;
        let cy = 0;

        for (let i = 0; i < pos.count; i++) {
            assert.equal(pos.getZ(i), 0);
            cx += pos.getX(i) / pos.count;
            cy += pos.getY(i) / pos.count;
        }

        assert.ok(Math.abs(cx - nextWcs.centerX) < 1e-5);
        assert.ok(Math.abs(cy - nextWcs.centerY) < 1e-5);

        assert.ok(Math.abs(
            pos.getY(1) - pos.getY(0)
            - nextWcs.yx * 1024
        ) < 1e-5);
    };

    checkGeometry();

    // Repeating the update must not accumulate the WCS translation.
    UpdateModelTexture(
        group, newTexture, info, nextMeta, 132
    );

    checkGeometry();

    assert.equal(mesh.position.length(), 0);
});
