//! Describes the last frame to screen readers.

use crate::ui::State;
use accesskit::{Action, Live, Node, NodeId, Rect, Role, TreeId, TreeInfo, TreeUpdate};

const ROOT: NodeId = NodeId(1);

pub fn tree(state: &State, title: &str, scale: f32) -> TreeUpdate {
    let mut root = Node::new(Role::Window);
    root.set_label(title);
    root.set_children(state.nodes.iter().map(|n| NodeId(n.id)).collect::<Vec<_>>());
    let mut nodes = vec![(ROOT, root)];
    for n in &state.nodes {
        let mut node = Node::new(if n.button { Role::Button } else { Role::Label });
        let at = |v: f32| (v * scale) as f64;
        node.set_bounds(Rect {
            x0: at(n.rect.x),
            y0: at(n.rect.y),
            x1: at(n.rect.x + n.rect.w),
            y1: at(n.rect.y + n.rect.h),
        });
        if n.button {
            node.set_label(n.name.as_str());
            node.add_action(Action::Click);
            node.add_action(Action::Focus);
        } else {
            node.set_value(n.name.as_str());
            node.set_live(Live::Polite);
        }
        nodes.push((NodeId(n.id), node));
    }
    let focus = state
        .focus
        .filter(|f| state.nodes.iter().any(|n| n.id == *f))
        .map_or(ROOT, NodeId);
    TreeUpdate {
        nodes,
        tree: Some(TreeInfo::new(ROOT)),
        tree_id: TreeId::ROOT,
        focus,
    }
}
