"""Overhang audit: every STL in stl/ in all six axis-aligned print orientations.
Reports overhang area (faces that need support in Orca: slope from horizontal under the 40 degree threshold),
bed contact, and clusters of flat overhangs (bridges). Run from hardware/:  python3 audit/overhang_audit.py [glob]
The part's documented orientation is in PRINTED (cad/sorter.py); this just shows which orientation is cleanest."""
import sys, glob, os, numpy as np, trimesh
from trimesh import graph
ROT = {  # print orientation -> rotation taking that face down
 "+Z up": np.eye(4),
 "-Z up (flip)": trimesh.transformations.rotation_matrix(np.pi,[1,0,0]),
 "X down": trimesh.transformations.rotation_matrix(np.pi/2,[0,1,0]),
 "-X down": trimesh.transformations.rotation_matrix(-np.pi/2,[0,1,0]),
 "Y down": trimesh.transformations.rotation_matrix(-np.pi/2,[1,0,0]),
 "-Y down": trimesh.transformations.rotation_matrix(np.pi/2,[1,0,0]),
}
def analyze(m, ang=40.0):
    s=np.cos(np.radians(ang))   # Orca: support where slope from horizontal < ang, i.e. nz < -cos(ang)
    n=m.face_normals; a=m.area_faces; c=m.triangles_center
    zmin=m.bounds[0][2]
    bed=(n[:,2]<-0.99)&(c[:,2]<zmin+0.3)
    oh=(n[:,2]<-s)&~bed&(c[:,2]>zmin+0.3)
    idx=np.where(oh)[0]
    clusters=[]
    if len(idx):
        adj=m.face_adjacency
        keep=np.isin(adj[:,0],idx)&np.isin(adj[:,1],idx)
        comps=graph.connected_components(adj[keep],nodes=idx)
        for comp in comps:
            comp=np.array(comp); ar=a[comp].sum()
            if ar<12: continue
            V=m.triangles[comp].reshape(-1,3)
            lo=V.min(0); hi=V.max(0)
            flat=(n[comp,2].mean()<-0.95)
            span=sorted((hi-lo)[:2])  # xy extent
            clusters.append((ar,lo,hi,flat,span))
    clusters.sort(key=lambda t:-t[0])
    return a[bed].sum(), a[oh].sum(), clusters
if __name__=="__main__":
    for f in sorted(glob.glob(sys.argv[1] if len(sys.argv)>1 else "stl/*.stl")):
        name=os.path.basename(f)[:-4]
        m0=trimesh.load(f)
        res=[]
        for k,R in ROT.items():
            m=m0.copy(); m.apply_transform(R); m.apply_translation([0,0,-m.bounds[0][2]])
            bed,ohA,cl=analyze(m)
            res.append((ohA,k,bed,cl,m.bounds[1][2]))
        res.sort(key=lambda t:(t[0]-0.0*t[2]))
        print(f"== {name}")
        for ohA,k,bed,cl,h in res[:2]:
            big=[c for c in cl if c[3] and min(c[4])>=8 and c[0]>=60]
            print(f"   {k:14s} overhang {ohA:7.0f} mm2  bed {bed:7.0f} mm2  h {h:5.0f}  clusters>=12mm2: {len(cl)}  flat-bridges: {len(big)}")
