predicate cell_equals_expression(array[int] of var int: cells, var int: value) =
    forall(i in index_set(cells))(cells[i] = value);
