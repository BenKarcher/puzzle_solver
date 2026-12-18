predicate cell_in_values(array[int] of var int: cells, array[int] of var int: values) =
    forall(i in index_set(cells))(
        exists(j in index_set(values))(cells[i] = values[j])
    );
